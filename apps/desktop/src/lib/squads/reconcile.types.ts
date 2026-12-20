import type { LoadoutMod, OwnLoadout } from "@deadlock-mods/shared";
import type { ProfileId } from "@/types/profiles";
import type { MainPriorities } from "./main-priorities";
import type { ProvenanceRecord } from "./provenance";

export type MemberMode = "ignore" | "ask" | "auto";

export interface SquadMemberState {
  memberId: string;
  mode: MemberMode;
  /** Null when the member stopped sharing skins or never published. */
  published: Pick<OwnLoadout, "revision" | "loadout"> | null;
  /** False keeps the member's skins from going on; ones already on come off at the next launch. */
  online: boolean;
  /** Tiers of the member's mains; any other hero, or every hero when absent, is at the default tier. */
  priorities?: MainPriorities;
}

export interface ModVerdict {
  inCatalog: boolean;
  /**
   * Absent from a catalog that has not finished a full crawl, which proves
   * nothing: the mod is neither offered nor taken back off.
   */
  pending?: true;
  /**
   * `isSkinForHero` on the receiver's own catalog or library record, for the
   * hero the friend filed it under; never taken from the friend's loadout. A
   * mod filed under several heroes counts as a skin for none.
   */
  skinForHero: boolean;
  /** Undefined when the catalog does not say. */
  nsfw?: boolean;
  policyBlocked: boolean;
  /** Installed in the active profile, whichever hero local detection files it under. */
  installed: boolean;
  downloaded: boolean;
}

/** One skin a member publishes for one hero; derived once per cycle, every loadout walk filters these. */
export type Offer = {
  member: SquadMemberState;
  /** As published in the loadout. */
  heroKey: string;
  mod: LoadoutMod;
};

export interface ReconciliationInput {
  profileId: ProfileId;
  /**
   * Squad join order. For each hero the member whose mod passes the filters
   * wins by the hero's tier, then by already having it on, then by this order.
   */
  members: readonly SquadMemberState[];
  /** `squadOffers(members)`. */
  offers: readonly Offer[];
  /** Installed skins per hero in the active profile. */
  activeSkins: ReadonlyMap<string, readonly string[]>;
  records: readonly ProvenanceRecord[];
  /** A mod without a verdict counts as unknown to the catalog. */
  verdicts: ReadonlyMap<string, ModVerdict>;
  allowNsfw: boolean;
  gameRunning: boolean;
  /**
   * The cycle run just before the game starts: the only one that takes off
   * skins of members who went offline, so presence never swaps files back and
   * forth between launches.
   */
  launching: boolean;
  /** Heroes whose friend skins are never offered or put on; one already on comes off. */
  keepOwnSkinHeroes: ReadonlySet<string>;
  /**
   * `dismissedKey`s of friend skins the user took off. The caller drops an
   * entry once that member publishes another mod for the hero.
   */
  dismissed: ReadonlySet<string>;
  /**
   * Offers the user accepted, by `friendSkinId`, with whether the answer
   * covered taking the user's own skin off. They go on like an auto member's.
   */
  accepted: ReadonlyMap<string, boolean>;
  /** Members whose offers download before the user answers them. */
  downloadAhead: ReadonlySet<string>;
}

export type SkipReason =
  | "not-in-catalog"
  | "policy-blocked"
  | "nsfw-blocked"
  | "own-skin"
  | "not_a_skin_for_hero"
  | "dismissed"
  | "offline";

interface SkipAction {
  kind: "skip";
  heroKey: string;
  memberId: string;
  remoteId: string;
  reason: SkipReason;
}

interface DownloadAction {
  kind: "download";
  mod: LoadoutMod;
}

/**
 * Persist `record` as pending first, uninstall `uninstall`, install `mod`,
 * then persist the record settled. Steps already done after a crash are no-ops.
 */
export interface InstallAction {
  kind: "install";
  mod: LoadoutMod;
  record: ProvenanceRecord;
  uninstall: string[];
}

/** A notice only: an ask member's pick waits for the user's answer. */
interface ProposeAction {
  kind: "propose";
  memberId: string;
  heroKey: string;
  mod: LoadoutMod;
  replacesOwnSkin: boolean;
}

/** Persist `record` as pending, uninstall `uninstall`, install `reinstall`, and only then drop it. */
export interface RestoreAction {
  kind: "restore";
  record: ProvenanceRecord;
  uninstall: string[];
  reinstall: string[];
}

/** Drop `record` without touching files: the user put their own skin on since. */
interface ReleaseAction {
  kind: "release";
  record: ProvenanceRecord;
}

/** A file change held until the game exits. */
interface DeferAction {
  kind: "defer";
  action: InstallAction | RestoreAction;
}

export type ReconcileAction =
  | SkipAction
  | DownloadAction
  | InstallAction
  | ProposeAction
  | RestoreAction
  | ReleaseAction
  | DeferAction;

export type ReconciliationPlan = ReconcileAction[];
