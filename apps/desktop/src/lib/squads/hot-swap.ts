import { create } from "zustand";
import { createLogger } from "@/lib/logger";
import { readModFileTree } from "@/lib/mods/read-mod-file-tree";
import { usePersistedStore } from "@/lib/store";
import type { SquadsLaunchOnly } from "@/types/generated/SquadsLaunchOnly";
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
import { nextMatchSkinsOn } from "@/lib/next-match-skins";
import { type MatchmakingPause, matchmakingPause } from "./matchmaking-guard";
import {
  applyHideoutOverlay,
  applySquadsOverlay,
  getMatchmakingGuard,
  getSquadsLaunchOnly,
  getSquadsSwappableSkins,
  removalCount,
  removeSquadsOverlays,
} from "./next-match-commands";
import { type SquadSkinResolver, squadSkinResolver } from "./squad-skin-tree";
import { activeSkinsByHero } from "./reception-input";
import { skinSession } from "./reception";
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

/** The hideout's copy of the next-match skins. */
type HideoutState =
  | { kind: "ready" }
  /** It waits for the game to let go of the hideout's map, during the next match. */
  | { kind: "pending" }
  /** It cannot go in for a reason the user can act on. */
  | { kind: "refusal"; reason: HideoutRefusal };

export type HotSwapStatus =
  | { kind: "applied"; heroes: string[]; at: number; hideout: HideoutState }
  | { kind: "inUse" }
  /** A removal waits for the game to let go of a map, the hideout's for a whole hideout stay. */
  | { kind: "removing" }
  | { kind: "refused"; reason: SquadsOverlayRefusal["kind"] }
  | { kind: "nothing" }
  | { kind: "needsDownload" }
  /**
   * Off from the start of matchmaking until back in the hideout after the
   * match, while in a party someone else leads (whose matches start without a
   * log line), or because the console log cannot tell matchmaking from a
   * private match.
   */
  | { kind: "paused"; reason: MatchmakingPause }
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

const friendOverlays = new Map<SquadsOverlayMap, AbortSignal>();

const setOverlayPicks = (
  map: SquadsOverlayMap,
  outcome: SquadsOverlayOutcome,
  heroes: readonly NextMatchHero[],
) => {
  if (outcome.status !== "applied" && outcome.status !== "unchanged") return;
  if (heroes.some((hero) => hero.friend))
    friendOverlays.set(map, skinSession());
  else friendOverlays.delete(map);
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
let lastFriendSkins: {
  skins: NextMatchSkins;
  removals: number;
  session: AbortSignal;
} | null = null;

/**
 * Before any cycle could tell, this session has shown no friend skin, so own
 * picks go on alone: a closed or unreachable server must not hold them back.
 *
 * shortcut: an overlay a previous app session wrote while the game kept
 * running loses its friend skins until the server answers again.
 */
const knownFriendSkins = (): NextMatchSkins | null => {
  if (lastFriendSkins === null || lastFriendSkins.session.aborted)
    return NO_FRIEND_SKINS;
  return lastFriendSkins.removals === removalCount()
    ? lastFriendSkins.skins
    : null;
};

const findLocal = (remoteId: string) =>
  usePersistedStore
    .getState()
    .localMods.find((entry) => entry.remoteId === remoteId);

/** The VPKs an install would pick; null when they cannot be picked without asking. */
const overlaySkin = async (
  remoteId: string,
  resolver: SquadSkinResolver,
  friend: HotSwapSkin | null,
): Promise<SquadsOverlaySkin | null> => {
  const local = findLocal(remoteId);
  if (!local || local.usesCriticalPaths) return null;
  if (local.status === ModStatus.Installed) {
    return { modId: local.remoteId, vpkNames: [] };
  }
  const tree = await resolver.resolveSquadSkinTree(local, friend?.mod);
  return (
    tree && {
      modId: local.remoteId,
      vpkNames: tree.files
        .filter((file) => file.is_selected)
        .map((file) => file.name),
    }
  );
};

const activeProfileResolver = () =>
  squadSkinResolver(
    usePersistedStore.getState().getActiveProfile()?.folderName ?? null,
  );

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
 * What an own pick for `hero` leaves until the game restarts, given the skins
 * installed for it at launch, the set a swap hides. Null when the pick changes nothing, the
 * game mounted no profile, or the pick's files cannot be resolved.
 */
export const pickLaunchOnly = async (
  hero: string,
  pick: string | null,
  launch: readonly string[],
  nativeCards: boolean,
): Promise<SquadsLaunchOnly | null> => {
  const [change] = nextMatchHeroes(
    [],
    [{ heroKey: hero, remoteId: pick }],
    new Map([[hero, launch]]),
  );
  if (!change) return null;
  const skin =
    change.show === null
      ? null
      : await overlaySkin(change.show, activeProfileResolver(), null);
  if (change.show !== null && !skin) return null;
  return getSquadsLaunchOnly(skin ? [skin] : [], change.hide, nativeCards);
};

/**
 * Where each of the user's own skins would be read from by a next-match apply.
 * A skin an apply would skip is "unavailable", with the reason. Null when the
 * running game mounted no profile.
 */
export const swappableOwnSkins = async (
  remoteIds: readonly string[],
): Promise<Map<string, OwnSkinSource> | null> => {
  const resolver = activeProfileResolver();
  const skins = await Promise.all(
    remoteIds.map((remoteId) => overlaySkin(remoteId, resolver, null)),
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
  const resolver = activeProfileResolver();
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
            : (await overlaySkin(remoteId, resolver, null))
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
        hideout: { kind: "pending" },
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
        setStatus({
          kind: "applied",
          heroes,
          at: Date.now(),
          hideout: { kind: "ready" },
        });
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
  friendOverlays.clear();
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

/**
 * Says the skins are out for the pause. The backend's guard removes them and
 * retries while the game holds a file, so a removal that waits keeps the notice.
 */
export const showPause = (pause: MatchmakingPause) => {
  setStatus({ kind: "paused", reason: pause });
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
  if (useHotSwapStatus.getState().status?.kind === "paused") setStatus(null);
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

const sameHideout = (a: HideoutState, b: HideoutState) =>
  a.kind === b.kind &&
  (a.kind !== "refusal" || (b.kind === "refusal" && a.reason === b.reason));

const setHideout = (hideout: HideoutState) => {
  const { status } = useHotSwapStatus.getState();
  if (status?.kind === "applied" && !sameHideout(status.hideout, hideout)) {
    setStatus({ ...status, hideout });
  }
};

/** What the hideout's apply left, as the status shows it. */
const hideoutState = (outcome: SquadsOverlayOutcome): HideoutState => {
  if (outcome.status === "deferred") return { kind: "pending" };
  return outcome.status === "refused" && isHideoutRefusal(outcome.reason.kind)
    ? { kind: "refusal", reason: outcome.reason.kind }
    : { kind: "ready" };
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
    outcome = await applyHideoutOverlay(
      skins,
      hidden,
      usePersistedStore.getState().squadsNativeCards,
    );
  } catch (error) {
    logger.withError(error).warn("Could not prepare skins for the hideout");
    setHideout({ kind: "ready" });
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
  setHideout(hideoutState(outcome));
  return outcome.status === "deferred";
};

/**
 * The game frees the hideout's map only while a match runs, which can be
 * shorter than a reception cycle; a built copy that waits is retried this often.
 */
export const HIDEOUT_RETRY_MS = 2_000;

let hideoutQueue: Promise<void> = Promise.resolve();
let hideoutSession: AbortSignal | undefined;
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
  hideoutSession = skinSession();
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

/** Retire the last account's copies before any new server or profile lookup can stall. */
export const settlePreviousSkinSession = async (): Promise<boolean> => {
  // An old hideout write can still remove both maps as it finishes.
  const previous = hideoutSession?.aborted === true;
  if (previous) {
    await hideoutSettled();
    hideoutSession = undefined;
  }
  if ([...friendOverlays.values()].some((session) => session.aborted)) {
    await removeNextMatchSkins();
    return true;
  }
  return previous;
};

/**
 * Puts the friend skins this session waits for and the user's own picks into
 * the next match while the game runs, or takes them out. A file the game
 * holds is retried next cycle. `next` is null when the cycle could not tell
 * the friend skins. Applying or undoing an own pick can then reuse the
 * last known friend skins unless the profile is blocked or a separate
 * removal invalidated them.
 */
export const updateNextMatch = async (
  gameRunning: boolean,
  enabled: boolean,
  next: NextMatchSkins | null,
  blocked: boolean,
): Promise<void> => {
  const session = skinSession();
  const rememberFriendSkins = (skins = next) => {
    if (skins) lastFriendSkins = { skins, removals: removalCount(), session };
  };
  rememberFriendSkins();
  const state = usePersistedStore.getState();
  const picks = blocked
    ? []
    : state.ownSkinPicks.filter(
        (pick) => pick.profileId === state.activeProfileId,
      );
  const hasOwnOverlay = Object.values(useOverlayPicks.getState().picks).some(
    (map) => map.size > 0,
  );
  const friends =
    next ??
    (!blocked && (picks.length > 0 || hasOwnOverlay)
      ? knownFriendSkins()
      : null);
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
    // A deferred Undo must be able to retry with the same cached set.
    rememberFriendSkins(enabled ? friends : next);
    return;
  }
  if (step !== "apply" || !heroes) return;
  // A removal outside this cycle (option off, sign-out, profile switch) wins
  // over an apply that was already under way.
  const removalsBefore = removalCount();
  const wanted = () =>
    !session.aborted &&
    nextMatchSkinsOn(usePersistedStore.getState()) &&
    removalCount() === removalsBefore;
  const skinWaits = (skin: HotSwapSkin) =>
    recordActivity({
      kind: "hotSwapSkinWaits",
      heroKey: skin.heroKey,
      memberName: memberName(skin.memberId),
      key: `hotSwapSkinWaits:${skin.memberId}:${skin.heroKey}:${skin.mod.remoteId}`,
    });
  const resolver = squadSkinResolver(
    state.getActiveProfile()?.folderName ?? null,
  );
  if (
    !(await resolver.snapshot()) &&
    heroes.some((hero) => hero.show !== null)
  ) {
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
        : await overlaySkin(hero.show, resolver, hero.friend);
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
      ? applySquadsOverlay(
          skins(),
          hidden(),
          usePersistedStore.getState().squadsNativeCards,
        )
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
