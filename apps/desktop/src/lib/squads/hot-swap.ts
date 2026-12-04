import { create } from "zustand";
import { silentFileTreeOrDisabled } from "@/hooks/use-unattended-mod-swap";
import { createLogger } from "@/lib/logger";
import { readModFileTree } from "@/lib/mods/read-mod-file-tree";
import { usePersistedStore } from "@/lib/store";
import { getProfileVpkSnapshot } from "@/lib/tauri-commands";
import type { SquadsOverlayMap } from "@/types/generated/SquadsOverlayMap";
import type { SquadsOverlayOutcome } from "@/types/generated/SquadsOverlayOutcome";
import type { SquadsOverlayRefusal } from "@/types/generated/SquadsOverlayRefusal";
import type { SquadsOverlaySkin } from "@/types/generated/SquadsOverlaySkin";
import { ModStatus } from "@/types/mods";
import {
  type HotSwapSkin,
  type HotSwapSkins,
  hotSwapStep,
  type NextMatchHero,
  nextMatchHeroes,
} from "./hot-swap-skins";
import { nextMatchSkinsOn } from "./active-sync-server";
import { type MatchmakingPause, matchmakingPause } from "./matchmaking-guard";
import {
  applyHideoutOverlay,
  applySquadsOverlay,
  getMatchmakingGuard,
  getSquadsSwappableSkins,
  removalCount,
  removeSquadsOverlays,
} from "./next-match-commands";
import { receptionSession } from "./reception";
import { activeSkinsByHero } from "./reception-input";
import { useSquadActivity } from "./squad-activity";
import { type OwnSkinSource, unavailableReason } from "./wardrobe";

const logger = createLogger("squad-hot-swap");

/** Hideout refusals the user can act on: free disk space, or pick smaller skins. */
type HideoutRefusal = Extract<
  SquadsOverlayRefusal["kind"],
  "lowDiskSpace" | "tooLarge"
>;

const isHideoutRefusal = (
  kind: SquadsOverlayRefusal["kind"],
): kind is HideoutRefusal => kind === "lowDiskSpace" || kind === "tooLarge";

export type HotSwapStatus =
  | {
      kind: "applied";
      heroes: string[];
      at: number;
      /** The hideout's copy waits for the game to let go of it, during the next match. */
      hideoutPending?: boolean;
      /** Why the hideout's copy cannot go in, when the user can act on it. */
      hideoutRefused?: HideoutRefusal;
    }
  | { kind: "inUse" }
  /** A removal waits for the game to let go of a map, the hideout's for a whole hideout stay. */
  | { kind: "removing" }
  | { kind: "refused"; reason: SquadsOverlayRefusal["kind"] }
  | { kind: "nothing" }
  | { kind: "needsDownload" }
  /** Off from the start of matchmaking until back in the hideout after the match. */
  | { kind: "paused" }
  /** Off because the console log cannot tell matchmaking from a private match. */
  | { kind: "pausedNoLog" }
  /** Off while in a party someone else leads, whose matches start without a log line. */
  | { kind: "pausedMember" }
  | { kind: "failed" };

/** What the latest attempt left for the next match; null before any this session. */
export const useHotSwapStatus = create<{ status: HotSwapStatus | null }>()(
  () => ({ status: null }),
);

const setStatus = (status: HotSwapStatus | null) =>
  useHotSwapStatus.setState({ status });

/** Per map, the own pick each hero wears in the overlay last written there. */
export type OverlayPicks = Partial<
  Record<SquadsOverlayMap, ReadonlyMap<string, string | null>>
>;

export const useOverlayPicks = create<{ picks: OverlayPicks }>()(() => ({
  picks: {},
}));

const setOverlayPicks = (
  map: SquadsOverlayMap,
  outcome: SquadsOverlayOutcome,
  heroes: readonly NextMatchHero[],
) => {
  if (outcome.status !== "applied" && outcome.status !== "unchanged") return;
  const picks = new Map(
    heroes.flatMap((hero): [string, string | null][] =>
      hero.friend ? [] : [[hero.heroKey, hero.show]],
    ),
  );
  useOverlayPicks.setState((state) => ({
    picks: { ...state.picks, [map]: picks },
  }));
};

export type NextMatchSkins = {
  skins: HotSwapSkins;
  memberNames: ReadonlyMap<string, string>;
  profileFolder: string | null;
};

export const NO_FRIEND_SKINS: NextMatchSkins = {
  skins: { ready: [], notDownloaded: [] },
  memberNames: new Map(),
  profileFolder: null,
};

/**
 * The friend skins of the last cycle that could tell, so own picks still apply
 * while the squads server cannot be reached. Any removal makes them stale.
 */
let lastFriendSkins: { skins: NextMatchSkins; removals: number } | null = null;

const knownFriendSkins = (): NextMatchSkins | null =>
  lastFriendSkins?.removals === removalCount() ? lastFriendSkins.skins : null;

const readSnapshot = (folder: string | null) =>
  getProfileVpkSnapshot(folder).catch((error) => {
    logger
      .withMetadata({ profileFolder: folder })
      .withError(error)
      .warn("Could not read the profile's files for next-match skins");
    return undefined;
  });

type Snapshot = Awaited<ReturnType<typeof readSnapshot>>;

const findLocal = (remoteId: string) =>
  usePersistedStore
    .getState()
    .localMods.find((entry) => entry.remoteId === remoteId);

/** The VPKs an install would pick; null when they cannot be picked without asking. */
const overlaySkin = async (
  remoteId: string,
  snapshot: Snapshot,
  friend: HotSwapSkin | null,
): Promise<SquadsOverlaySkin | null> => {
  const local = findLocal(remoteId);
  if (!local || local.usesCriticalPaths) return null;
  if (local.status === ModStatus.Installed) {
    return { modId: local.remoteId, vpkNames: [] };
  }
  const tree = await silentFileTreeOrDisabled(
    local,
    snapshot,
    friend
      ? {
          selectedFiles: friend.mod.selectedFiles,
          selectedVpks: friend.mod.selectedVpks,
          chosen: receptionSession.chosen.get(remoteId),
        }
      : undefined,
    receptionSession.chosen.get(remoteId),
  );
  return (
    tree && {
      modId: local.remoteId,
      vpkNames: tree.files
        .filter((file) => file.is_selected)
        .map((file) => file.name),
    }
  );
};

/** Why `overlaySkin` found no files for one of the user's own skins. */
const unresolved = async (remoteId: string): Promise<OwnSkinSource> => {
  const local = findLocal(remoteId);
  const tree =
    local &&
    (local.installedFileTree ??
      (await readModFileTree(local).catch(() => undefined)));
  return { source: "unavailable", ...unavailableReason(local, tree) };
};

/**
 * Where each of the user's own skins would be read from by a next-match apply.
 * A skin an apply would skip is "unavailable", with the reason. Null when the
 * running game mounted no profile.
 */
export const swappableOwnSkins = async (
  remoteIds: readonly string[],
): Promise<Map<string, OwnSkinSource> | null> => {
  const snapshot = await readSnapshot(
    usePersistedStore.getState().getActiveProfile()?.folderName ?? null,
  );
  const skins = await Promise.all(
    remoteIds.map((remoteId) => overlaySkin(remoteId, snapshot, null)),
  );
  const resolvable = skins.flatMap((skin) => (skin ? [skin] : []));
  const found =
    resolvable.length > 0 ? await getSquadsSwappableSkins(resolvable) : [];
  if (found === null) return null;
  const sources = new Map<string, OwnSkinSource>(
    await Promise.all(
      remoteIds.map(
        async (remoteId, index): Promise<[string, OwnSkinSource]> => [
          remoteId,
          skins[index]
            ? { source: "unavailable", reason: "missing" }
            : await unresolved(remoteId),
        ],
      ),
    ),
  );
  for (const { modId, source } of found) {
    // The profile and DMM's library hold no file for the pick.
    sources.set(
      modId,
      source === "unavailable" ? { source, reason: "missing" } : { source },
    );
  }
  return sources;
};

/**
 * The same view with the game closed: installed skins are worn, the others go
 * on right away unless putting them on would need the user, as at game close.
 */
export const ownSkinSourcesWhileClosed = async (
  remoteIds: readonly string[],
): Promise<Map<string, OwnSkinSource>> => {
  const snapshot = await readSnapshot(
    usePersistedStore.getState().getActiveProfile()?.folderName ?? null,
  );
  const installed = new Set(
    usePersistedStore
      .getState()
      .localMods.filter((mod) => mod.status === ModStatus.Installed)
      .map((mod) => mod.remoteId),
  );
  return new Map(
    await Promise.all(
      remoteIds.map(
        async (remoteId): Promise<[string, OwnSkinSource]> => [
          remoteId,
          installed.has(remoteId)
            ? { source: "mounted" }
            : (await overlaySkin(remoteId, snapshot, null))
              ? { source: "profile" }
              : await unresolved(remoteId),
        ],
      ),
    ),
  );
};

const recordOutcome = (
  outcome: SquadsOverlayOutcome,
  shown: readonly NextMatchHero[],
  memberName: (memberId: string) => string,
) => {
  const recordActivity = useSquadActivity.getState().record;
  const heroes = shown.map((hero) => hero.heroKey);
  switch (outcome.status) {
    case "applied":
      // The hideout's copy is confirmed after it, since the game usually holds that map.
      setStatus({
        kind: "applied",
        heroes,
        at: Date.now(),
        hideoutPending: true,
      });
      for (const { friend: skin } of shown) {
        if (!skin) continue;
        recordActivity({
          kind: "hotSwapApplied",
          heroKey: skin.heroKey,
          memberName: memberName(skin.memberId),
          key: `hotSwapApplied:${skin.memberId}:${skin.heroKey}:${skin.mod.remoteId}`,
        });
      }
      return;
    case "unchanged": {
      const { status } = useHotSwapStatus.getState();
      if (status?.kind !== "applied") {
        setStatus({ kind: "applied", heroes, at: Date.now() });
      }
      return;
    }
    case "deferred":
      setStatus({ kind: "inUse" });
      return;
    case "removed":
      setStatus({ kind: "nothing" });
      return;
    case "refused": {
      const { reason } = outcome;
      if (reason.kind === "gameNotRunning") {
        setStatus(null);
        return;
      }
      setStatus({ kind: "refused", reason: reason.kind });
      recordActivity({
        kind: "hotSwapRefused",
        heroKey: "",
        reason: reason.kind,
        key: `hotSwapRefused:${reason.kind}:${shown
          .map((hero) => `${hero.heroKey}=${hero.show}`)
          .sort()
          .join(",")}`,
      });
      logger
        .withMetadata({ reason })
        .info("Skins cannot show from the next match");
    }
  }
};

/** False while the game holds the file or the removal failed; a later cycle retries. */
export const removeNextMatchSkins = async (): Promise<boolean> => {
  if (!usePersistedStore.getState().gamePath) return true;
  const outcome = await removeSquadsOverlays();
  if (outcome === null) {
    setStatus({ kind: "failed" });
    return false;
  }
  if (outcome.status === "deferred") {
    setStatus({ kind: "removing" });
    return false;
  }
  setStatus(null);
  useOverlayPicks.setState({ picks: {} });
  return true;
};

/** Null when the guard is off or the log says the player is not in matchmaking. */
const readMatchmakingPause = async (): Promise<MatchmakingPause | null> => {
  if (!usePersistedStore.getState().hotSwapMatchmakingGuard) return null;
  const guard = await getMatchmakingGuard().catch((error) => {
    logger.withError(error).warn("Could not read the matchmaking state");
    return null;
  });
  return matchmakingPause(guard);
};

const PAUSE_STATUS = {
  matchmaking: { kind: "paused" },
  partyMember: { kind: "pausedMember" },
  noConsoleLog: { kind: "pausedNoLog" },
} satisfies Record<MatchmakingPause, HotSwapStatus>;

/**
 * Says the skins are out for the pause. The backend's guard removes them and
 * retries while the game holds a file, so a removal that waits keeps the notice.
 */
export const showPause = (pause: MatchmakingPause) => {
  setStatus(PAUSE_STATUS[pause]);
  useOverlayPicks.setState({ picks: {} });
};

/**
 * Says the skins are out for the pause, then takes them out. The notice stays
 * over a removal that waits for the game, and a status an apply sets meanwhile
 * is newer than it. False while a file is still in, so the caller retries.
 */
export const pauseNextMatch = async (
  pause: MatchmakingPause,
): Promise<boolean> => {
  showPause(pause);
  if (!usePersistedStore.getState().gamePath) return true;
  const outcome = await removeSquadsOverlays();
  return outcome !== null && outcome.status !== "deferred";
};

/** Pauses when it must; true when it did, so the caller writes nothing. */
const pausedForMatchmaking = async (): Promise<boolean> => {
  const pause = await readMatchmakingPause();
  if (pause) {
    await pauseNextMatch(pause);
    return true;
  }
  const { status } = useHotSwapStatus.getState();
  if (
    status?.kind === "paused" ||
    status?.kind === "pausedNoLog" ||
    status?.kind === "pausedMember"
  ) {
    setStatus(null);
  }
  return false;
};

/** Takes the skins out and says why none show, unless the game still holds them. */
const showNoSkins = async (next: NextMatchSkins | null) => {
  if (!(await removeNextMatchSkins())) return;
  setStatus({
    kind:
      (next?.skins.notDownloaded.length ?? 0) > 0 ? "needsDownload" : "nothing",
  });
};

type ResolvedHero = { hero: NextMatchHero; skin: SquadsOverlaySkin | null };

const setHideoutState = (
  hideoutPending: boolean,
  hideoutRefused?: HideoutRefusal,
) => {
  const { status } = useHotSwapStatus.getState();
  if (
    status?.kind === "applied" &&
    (status.hideoutPending !== hideoutPending ||
      status.hideoutRefused !== hideoutRefused)
  ) {
    setStatus({ ...status, hideoutPending, hideoutRefused });
  }
};

/**
 * Puts the same skins in the hideout's map. Only the next match depends on
 * it, so a problem here is logged and only drops the hideout from the status.
 * True when the game holds the map, so the copy waits.
 */
const updateHideout = async (
  skins: SquadsOverlaySkin[],
  hidden: string[],
  heroes: readonly NextMatchHero[],
  wanted: () => boolean,
): Promise<boolean> => {
  if (!wanted() || (await pausedForMatchmaking())) return false;
  let outcome: SquadsOverlayOutcome;
  try {
    outcome = await applyHideoutOverlay(skins, hidden);
  } catch (error) {
    logger.withError(error).warn("Could not prepare skins for the hideout");
    setHideoutState(false);
    return false;
  }
  if (await pausedForMatchmaking()) return false;
  if (!wanted()) {
    await removeNextMatchSkins();
    return false;
  }
  if (outcome.status === "refused") {
    logger
      .withMetadata({ reason: outcome.reason })
      .info("Skins cannot show in the hideout");
  }
  setOverlayPicks("dlHideout", outcome, heroes);
  setHideoutState(
    outcome.status === "deferred",
    outcome.status === "refused" && isHideoutRefusal(outcome.reason.kind)
      ? outcome.reason.kind
      : undefined,
  );
  return outcome.status === "deferred";
};

/**
 * The game frees the hideout's map only while a match runs, which can be
 * shorter than a reception cycle; a built copy that waits is retried this often.
 */
export const HIDEOUT_RETRY_MS = 2_000;

let hideoutQueue: Promise<void> = Promise.resolve();
let hideoutRequest = 0;
let hideoutRetry: ReturnType<typeof setTimeout> | undefined;

/** Copies the skins into the hideout, retrying while the game holds it, until a newer set replaces them. */
const queueHideout = (
  skins: SquadsOverlaySkin[],
  hidden: string[],
  heroes: readonly NextMatchHero[],
  wanted: () => boolean,
) => {
  const request = ++hideoutRequest;
  clearTimeout(hideoutRetry);
  const attempt = () => {
    hideoutQueue = hideoutQueue
      .then(async () => {
        if (request !== hideoutRequest) return;
        const waits = await updateHideout(skins, hidden, heroes, wanted);
        if (waits && request === hideoutRequest) {
          hideoutRetry = setTimeout(attempt, HIDEOUT_RETRY_MS);
        }
      })
      .catch((error) => {
        logger.withError(error).warn("Could not prepare skins for the hideout");
      });
  };
  attempt();
};

/** Settles once the hideout copies started so far are done; a cycle does not wait for them. */
export const hideoutSettled = (): Promise<void> => hideoutQueue;

/**
 * Puts the friend skins this session waits for and the user's own picks into
 * the next match while the game runs, or takes them out. A file the game
 * holds is retried next cycle. `next` is null when the cycle could not tell
 * the friend skins; own picks then go with the last ones known, unless the
 * cycle is `blocked` or none are known since the last removal, which would
 * drop the friend skins already shown.
 */
export const updateNextMatch = async (
  gameRunning: boolean,
  enabled: boolean,
  next: NextMatchSkins | null,
  blocked: boolean,
): Promise<void> => {
  const rememberFriendSkins = () => {
    if (next) lastFriendSkins = { skins: next, removals: removalCount() };
  };
  rememberFriendSkins();
  const state = usePersistedStore.getState();
  const picks = blocked
    ? []
    : state.ownSkinPicks.filter(
        (pick) => pick.profileId === state.activeProfileId,
      );
  const friends = next ?? (picks.length > 0 ? knownFriendSkins() : null);
  const memberName = (memberId: string) =>
    friends?.memberNames.get(memberId) ?? memberId;
  const recordActivity = useSquadActivity.getState().record;
  if (gameRunning && enabled) {
    for (const skin of friends?.skins.notDownloaded ?? []) {
      recordActivity({
        kind: "hotSwapNeedsDownload",
        heroKey: skin.heroKey,
        memberName: memberName(skin.memberId),
        key: `hotSwapNeedsDownload:${skin.memberId}:${skin.heroKey}:${skin.mod.remoteId}`,
      });
    }
  }
  if (gameRunning && enabled && (await pausedForMatchmaking())) {
    rememberFriendSkins();
    return;
  }
  const heroes =
    friends &&
    nextMatchHeroes(
      friends.skins.ready,
      picks,
      activeSkinsByHero(state.localMods),
    );
  const step = hotSwapStep(gameRunning, enabled, heroes?.length ?? null);
  if (step === "remove") {
    if (enabled) await showNoSkins(friends);
    else await removeNextMatchSkins();
    // This cycle's own removal leaves the friend skins it was told current.
    rememberFriendSkins();
    return;
  }
  if (step !== "apply" || !heroes) return;
  // A removal outside this cycle (option off, sign-out, profile switch) wins
  // over an apply that was already under way.
  const removalsBefore = removalCount();
  const wanted = () =>
    nextMatchSkinsOn(usePersistedStore.getState()) &&
    removalCount() === removalsBefore;
  const skinWaits = (skin: HotSwapSkin) =>
    recordActivity({
      kind: "hotSwapSkinWaits",
      heroKey: skin.heroKey,
      memberName: memberName(skin.memberId),
      key: `hotSwapSkinWaits:${skin.memberId}:${skin.heroKey}:${skin.mod.remoteId}`,
    });
  const snapshot = await readSnapshot(
    state.getActiveProfile()?.folderName ?? null,
  );
  if (!snapshot && heroes.some((hero) => hero.show !== null)) {
    // Without it a pick whose download was cleaned up would drop from the set,
    // and the next cycle that reads it would put it back.
    logger.info(
      "Next-match skins stay as they are: the profile could not be read",
    );
    setStatus({ kind: "failed" });
    return;
  }
  const resolved: ResolvedHero[] = [];
  for (const hero of heroes) {
    const skin =
      hero.show === null
        ? null
        : await overlaySkin(hero.show, snapshot, hero.friend);
    if (hero.show !== null && !skin) {
      if (hero.friend) skinWaits(hero.friend);
      continue;
    }
    resolved.push({ hero, skin });
  }
  const skins = () => resolved.flatMap(({ skin }) => (skin ? [skin] : []));
  const hidden = () => [...new Set(resolved.flatMap(({ hero }) => hero.hide))];
  const applyIfWanted = async () =>
    resolved.length > 0 && wanted() && !(await readMatchmakingPause())
      ? applySquadsOverlay(skins(), hidden())
      : null;
  try {
    let outcome = await applyIfWanted();
    // One skin the profile cannot provide refuses the set; the others still show.
    while (
      outcome?.status === "refused" &&
      outcome.reason.kind === "missingSkin"
    ) {
      const { modId } = outcome.reason;
      const index = resolved.findIndex(({ skin }) => skin?.modId === modId);
      if (index === -1) break;
      const [missing] = resolved.splice(index, 1);
      if (!missing) break;
      if (missing.hero.friend) skinWaits(missing.hero.friend);
      outcome = await applyIfWanted();
    }
    // Matchmaking may have started while the files were written.
    if (await pausedForMatchmaking()) return;
    if (!wanted()) {
      // Takes back what this cycle may have written after that removal.
      if (outcome) await removeNextMatchSkins();
      return;
    }
    if (!outcome) {
      await showNoSkins(friends);
      rememberFriendSkins();
      return;
    }
    const shown = resolved.map(({ hero }) => hero);
    recordOutcome(outcome, shown, memberName);
    setOverlayPicks("start", outcome, shown);
    if (outcome.status !== "refused") {
      // Building the hideout's 300 MB map takes seconds; a pick shows as soon as the match's map is in.
      queueHideout(skins(), hidden(), shown, wanted);
    }
  } catch (error) {
    setStatus({ kind: "failed" });
    logger.withError(error).warn("Could not prepare skins for the next match");
  }
};
