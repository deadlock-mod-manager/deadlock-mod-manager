import { requiresFileSelection } from "@/lib/mods/mod-variants";
import type { SquadsOverlayMap } from "@/types/generated/SquadsOverlayMap";
import type { SquadsSkinSource } from "@/types/generated/SquadsSkinSource";
import type { LocalMod, ModFileTree } from "@/types/mods";
import type { HotSwapStatus, OverlayPicks } from "./hot-swap";
import type { MatchmakingPause } from "./matchmaking-guard";
import { SKIN_BENCH_ID } from "./skin-bench";

export type WardrobeSkin = Pick<
  LocalMod,
  "remoteId" | "name" | "author" | "images" | "thumbnailUrl" | "isNSFW"
>;

type WardrobeAvailability = "ready" | "checking" | "unavailable";

/** Why a skin cannot go on from the wardrobe, so the card can say what to do. */
export type Unavailable =
  | { reason: "criticalPaths" | "missing" }
  | { reason: "chooseVersion"; tree: ModFileTree };

/** Where a skin would be read from, and why not when it cannot be. */
export type OwnSkinSource =
  | { source: Exclude<SquadsSkinSource, "unavailable"> }
  | ({ source: "unavailable" } & Unavailable);

/**
 * Why a skin whose files could not be resolved without asking is unavailable.
 * `tree` is every file the download offers; several mean the user must pick.
 */
export const unavailableReason = (
  mod: Pick<LocalMod, "usesCriticalPaths"> | undefined,
  tree: ModFileTree | undefined,
): Unavailable =>
  mod?.usesCriticalPaths
    ? { reason: "criticalPaths" }
    : tree && (tree.has_multiple_files || requiresFileSelection(tree))
      ? { reason: "chooseVersion", tree }
      : { reason: "missing" };

const MISSING: Unavailable = { reason: "missing" };

export type WardrobeCard = {
  /** Null is the hero's default look. */
  remoteId: string | null;
  /** Worn in game now: since the game started, or from a loaded pick. */
  now: boolean;
  /** Mounted when the game started, no longer worn since a pick loaded. */
  installed: boolean;
  /** What the hero wears from the next match. */
  selected: boolean;
  /** The pick that differs from what the game started with. */
  next: boolean;
  availability: WardrobeAvailability;
  /** Set when `availability` is "unavailable". */
  unavailable?: Unavailable;
};

export type WardrobeHeroState = {
  cards: WardrobeCard[];
  /** A pick differs from what the hero wears in game. */
  pending: boolean;
  /** The pick is what the hero wears in game, from a loaded overlay. */
  live: boolean;
};

/**
 * What the overlays the game has loaded show for a hero, preferring the pick
 * when one of them shows it. Undefined when none changes the hero.
 */
export const loadedLook = (
  hero: string,
  pick: string | null | undefined,
  loaded: readonly SquadsOverlayMap[],
  shown: OverlayPicks,
): string | null | undefined => {
  const looks = loaded.flatMap((map) => {
    const look = shown[map]?.get(hero);
    return look === undefined ? [] : [look];
  });
  return pick !== undefined && looks.includes(pick) ? pick : looks[0];
};

/**
 * The cards of one hero: the default look first, then each skin.
 * `sources` is undefined while the files are still being checked; until then
 * the installed skins stand in for the ones the game started with.
 * `pick` is undefined when the user has not picked anything for the hero.
 * `worn` is the look a loaded overlay shows (see `loadedLook`); it replaces
 * the skins the game started with.
 */
export const wardrobeHeroState = (
  skinIds: readonly string[],
  installedIds: readonly string[],
  sources: ReadonlyMap<string, OwnSkinSource> | undefined,
  pick: string | null | undefined,
  worn?: string | null,
): WardrobeHeroState => {
  const mounted = sources
    ? skinIds.filter((id) => sources.get(id)?.source === "mounted")
    : installedIds.filter((id) => skinIds.includes(id));
  const wearing = worn === undefined ? mounted : worn === null ? [] : [worn];
  const pending =
    pick !== undefined &&
    (pick === null
      ? wearing.length > 0
      : wearing.length !== 1 || wearing[0] !== pick);
  const card = (remoteId: string | null): WardrobeCard => {
    const now =
      remoteId === null ? wearing.length === 0 : wearing.includes(remoteId);
    const source = remoteId === null ? undefined : sources?.get(remoteId);
    const unavailable =
      remoteId === null || !sources
        ? undefined
        : source === undefined
          ? MISSING
          : source.source === "unavailable"
            ? source
            : undefined;
    return {
      remoteId,
      now,
      installed:
        worn !== undefined &&
        !now &&
        remoteId !== null &&
        mounted.includes(remoteId),
      selected: pick === undefined ? now : remoteId === pick,
      next: pending && remoteId === pick,
      availability:
        remoteId === null
          ? "ready"
          : !sources
            ? "checking"
            : unavailable
              ? "unavailable"
              : "ready",
      unavailable,
    };
  };
  return {
    cards: [null, ...skinIds].map(card),
    pending,
    live: worn !== undefined && pick !== undefined && !pending,
  };
};

/**
 * A hero's cards with the skin test bench's build as a card of its own. A
 * running bench's build is the pick of its hero, over the user's pick; a
 * stopped one's stays worn until the game loads a map without it.
 */
export const wardrobeHeroLook = ({
  hero,
  skinIds,
  installedIds,
  sources,
  pick,
  benchRuns,
  loaded,
  shown,
}: {
  hero: string;
  skinIds: readonly string[];
  installedIds: readonly string[];
  sources: ReadonlyMap<string, OwnSkinSource> | undefined;
  pick: string | null | undefined;
  benchRuns: boolean;
  loaded: readonly SquadsOverlayMap[];
  shown: OverlayPicks;
}): WardrobeHeroState => {
  const next = benchRuns ? SKIN_BENCH_ID : pick;
  const worn = loadedLook(hero, next, loaded, shown);
  const ids =
    benchRuns || worn === SKIN_BENCH_ID ? [...skinIds, SKIN_BENCH_ID] : skinIds;
  return wardrobeHeroState(ids, installedIds, sources, next, worn);
};

/**
 * What a pick does: with the game closed it goes on right away; while the game
 * runs it shows from the next match, or not at all with the option off.
 * The swap itself still refuses while the game runs, whatever the mode said.
 */
export type WardrobeMode = "now" | "nextMatch" | "view";

export const wardrobeMode = (
  gameRunning: boolean,
  hotSwapEnabled: boolean,
): WardrobeMode =>
  !gameRunning ? "now" : hotSwapEnabled ? "nextMatch" : "view";

export type PickStatus =
  | { kind: "applying" }
  | { kind: "applied" }
  | { kind: "notApplied" }
  | { kind: "gameStarted" }
  | { kind: "preparing" }
  | { kind: "ready" }
  | { kind: "readyHideoutLater" }
  | { kind: "inMatch" }
  | { kind: "paused" }
  | { kind: "pausedNoLog" }
  | { kind: "waitsForClose" }
  | { kind: "refused"; reason: string }
  | { kind: "failed" }
  | { kind: "live" };

/**
 * The refusal or failure the apply after a pick left, to tell right away.
 * A status left unchanged was set by an earlier apply, already told.
 */
export const pickApplyProblem = (
  before: HotSwapStatus | null,
  after: HotSwapStatus | null,
): PickStatus | null =>
  after !== before && after?.kind === "refused"
    ? { kind: "refused", reason: after.reason }
    : after !== before && after?.kind === "failed"
      ? { kind: "failed" }
      : null;

/**
 * A pending pick that will not show from the next match: the match's map
 * refused it, or it waits for the game to close. A hideout-only refusal still
 * shows from the next match.
 */
export const pickWaitsForClose = (
  status: PickStatus,
  hotSwap: HotSwapStatus | null,
): boolean =>
  status.kind === "waitsForClose" ||
  (status.kind === "refused" && hotSwap?.kind === "refused");

/** When a pending pick will show, for the badge that names it. */
export type PickTiming = "nextMatch" | "hideout" | "close" | "later";

export const pendingPickTiming = (
  status: PickStatus | null,
  waitsForClose: boolean,
): PickTiming => {
  if (waitsForClose) return "close";
  switch (status?.kind) {
    case "paused":
    case "inMatch":
      return "hideout";
    case "pausedNoLog":
    case "failed":
      return "later";
    default:
      return "nextMatch";
  }
};

/** Picks on their way into the next match, where the model and the icons arrive at different times. */
const ON_THE_WAY: ReadonlySet<PickStatus["kind"]> = new Set([
  "preparing",
  "ready",
  "readyHideoutLater",
  "inMatch",
]);

/**
 * When the icons follow a pick. The Squads icon HUD, loaded only while it
 * matches the game's HUD layout, brings the top bar and kill feed along; the
 * hero cards option brings the loading screen and Select Hero art.
 */
export const pickIconsKey = (
  kind: PickStatus["kind"],
  iconHudLoaded: boolean,
  nativeCards: boolean,
) => {
  const cardsFollow = nativeCards && ON_THE_WAY.has(kind);
  if (iconHudLoaded) {
    return cardsFollow
      ? "wardrobe.status.withIconHudAndCards"
      : "wardrobe.status.withIconHud";
  }
  if (cardsFollow) return "wardrobe.status.withCards";
  return ON_THE_WAY.has(kind)
    ? "wardrobe.status.whenShown"
    : "wardrobe.status.iconsNextLaunch";
};

/** Whether a pick made with the game closed is what the hero now wears. */
export const pickWornStatus = (
  pick: string | null,
  wornIds: readonly string[],
): PickStatus =>
  (
    pick === null
      ? wornIds.length === 0
      : wornIds.length === 1 && wornIds[0] === pick
  )
    ? { kind: "applied" }
    : { kind: "notApplied" };

type PickNowOutcome = { status: PickStatus; drop: boolean };

/**
 * How a pick made with the game closed went, from what the hero wore before
 * and after its apply. A pick that changed nothing is dropped, so it never
 * lands later; one stopped halfway stays saved to finish at the next close.
 */
export const pickNowOutcome = (
  pick: string | null,
  wornBefore: readonly string[],
  wornAfter: readonly string[],
  stillSaved: boolean,
): PickNowOutcome => {
  const status = pickWornStatus(pick, wornAfter);
  if (status.kind === "applied") return { status, drop: false };
  const changed =
    wornAfter.length !== wornBefore.length ||
    wornAfter.some((id) => !wornBefore.includes(id));
  return changed && stillSaved
    ? { status: { kind: "waitsForClose" }, drop: false }
    : { status, drop: !changed };
};

/** One toast per hero, shared by the wardrobe and the apply at game close. */
export const pickToastId = (heroKey: string) => `wardrobe-pick:${heroKey}`;

export const PAUSED_PICK = {
  matchmaking: "paused",
  noConsoleLog: "pausedNoLog",
} satisfies Record<MatchmakingPause, PickStatus["kind"]>;

/**
 * How far a pending pick got. Only an apply that names the hero confirms it:
 * a skin the profile cannot provide is dropped from the set without a refusal.
 */
export const pickStatus = (
  heroKey: string,
  status: HotSwapStatus | null,
  applying: boolean,
): PickStatus => {
  if (applying || status === null) return { kind: "preparing" };
  switch (status.kind) {
    case "applied":
      if (!status.heroes.includes(heroKey)) return { kind: "waitsForClose" };
      if (status.hideout.kind === "refusal") {
        return { kind: "refused", reason: status.hideout.reason };
      }
      return {
        kind: status.hideout.kind === "pending" ? "readyHideoutLater" : "ready",
      };
    case "inUse":
      return { kind: "inMatch" };
    case "paused":
      return { kind: PAUSED_PICK[status.reason] };
    case "refused":
      return { kind: "refused", reason: status.reason };
    case "failed":
      return { kind: "failed" };
    case "nothing":
    case "needsDownload":
    case "removing":
      return { kind: "waitsForClose" };
  }
};
