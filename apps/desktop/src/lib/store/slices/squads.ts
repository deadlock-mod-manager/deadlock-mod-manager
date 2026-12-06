import { MAX_MAIN_HEROES, type NSFWSettings } from "@deadlock-mods/shared";
import type { StateCreator } from "zustand";
import {
  type MainHeroPriority,
  type MainPriorities,
  pruneMainPriorities,
} from "@/lib/squads/main-priorities";
import { type ProvenanceRecord, sameRecord } from "@/lib/squads/provenance";
import type { ProfileId } from "@/types/profiles";

const RECEPTION_MODES = ["ignore", "ask", "auto"] as const;
export type ReceptionMode = (typeof RECEPTION_MODES)[number];

/** The order reception choices are offered in, most hands-off first. */
export const RECEPTION_MODE_DISPLAY_ORDER = [
  "auto",
  "ask",
  "ignore",
] as const satisfies readonly ReceptionMode[];

const DEFAULT_RECEPTION_MODE: ReceptionMode = "ask";

export const isReceptionMode = (value: string): value is ReceptionMode =>
  RECEPTION_MODES.some((mode) => mode === value);

export const LAUNCH_MISSING_SKINS = ["ask", "download", "skip"] as const;
export type LaunchMissingSkins = (typeof LAUNCH_MISSING_SKINS)[number];

export const isLaunchMissingSkins = (
  value: string,
): value is LaunchMissingSkins =>
  LAUNCH_MISSING_SKINS.some((choice) => choice === value);

/** The user's own skin for a hero from the next match; a null mod is the game's own look. */
export type OwnSkinPick = {
  profileId: ProfileId;
  heroKey: string;
  remoteId: string | null;
};

export type SquadsState = {
  syncServerUrl: string | null;
  shareSkins: boolean;
  /** Squad members see a playing badge while the game runs; off leaves them only the online dot. */
  showWhenInGame: boolean;
  allowNsfwFromSquads: boolean;
  /** Null until the user answers the first-squad question; until then nothing goes on by itself. */
  receptionDefault: ReceptionMode | null;
  /** Skins of members the server has not seen lately are left off. */
  onlyWhenOnline: boolean;
  /** The name last sent to `syncServerUrl`; null until one is. */
  syncDisplayName: string | null;
  /** How skins from one squad member are received, keyed by `memberReceptionKey`. */
  memberReception: Record<string, ReceptionMode>;
  /** Squads joined through a stranger's invitation: a member without their own choice there is asked about, never auto. */
  askOnlySquads: string[];
  /** Friend skins placed in each profile, saved before their files change. */
  friendSkinRecords: ProvenanceRecord[];
  /** `dismissedKey`s of friend skins the user ignored or took off. */
  dismissedFriendSkins: Record<string, true>;
  /** Hero keys the user plays; when any are set, only their skins are published. Empty means every hero. */
  mainHeroes: string[];
  /** Raised tiers of `mainHeroes`; a main not listed is at the default tier. */
  mainPriorities: Record<string, MainHeroPriority>;
  /** What a modded launch does when friends' skins it would put on are not on this PC yet. */
  launchMissingSkins: LaunchMissingSkins;
  /** Friends' skins that pass the filters download ahead of any answer; downloading puts nothing on. */
  downloadInBackground: boolean;
  /** Experimental: friends' skins that change while the game runs show from the next match instead of waiting for it to close. */
  hotSwapEnabled: boolean;
  /** Keeps next-match skins off from the start of matchmaking until back in the hideout after the match. */
  hotSwapMatchmakingGuard: boolean;
  /** Loads the Squads icon HUD with next-match skins; off once the user disables or deletes it. */
  squadsIconHud: boolean;
  /** Picked while the game runs; installed for real once it closes, then cleared. */
  ownSkinPicks: OwnSkinPick[];
  /** Heroes where the user's own skin always stays on: friends' skins are never offered or put on there. */
  keepOwnSkinHeroes: string[];
  /** Heroes outside the roster the user was last warned about; a hero not listed brings the warning back. */
  dismissedOffRosterHeroes: string[];
  /** `squadPickKey`s of squad picks the user ignored. */
  dismissedSquadPicks: Record<string, true>;
  setSyncServerUrl: (url: string | null) => void;
  setShareSkins: (share: boolean) => void;
  setShowWhenInGame: (show: boolean) => void;
  setAllowNsfwFromSquads: (allow: boolean) => void;
  setReceptionDefault: (mode: ReceptionMode) => void;
  setOnlyWhenOnline: (only: boolean) => void;
  setSyncDisplayName: (name: string) => void;
  setMemberReception: (
    squadId: string,
    steamId: string,
    mode: ReceptionMode,
  ) => void;
  /** Returns the member to the user's default. */
  clearMemberReception: (squadId: string, steamId: string) => void;
  /** Marks the squad ask-only and turns its members already on auto to ask, so nothing there installs unasked. */
  askBeforeReceiving: (squadId: string) => void;
  /** Adds the record or replaces the one with the same identity. */
  saveFriendSkinRecord: (record: ProvenanceRecord) => void;
  dropFriendSkinRecord: (record: ProvenanceRecord) => void;
  dismissFriendSkin: (key: string) => void;
  forgetFriendSkinDismissals: (keys: readonly string[]) => void;
  /** Omitting `priorities` keeps the tiers of the heroes that stay. */
  setMainHeroes: (
    heroKeys: readonly string[],
    priorities?: MainPriorities,
  ) => void;
  setLaunchMissingSkins: (choice: LaunchMissingSkins) => void;
  setDownloadInBackground: (download: boolean) => void;
  /** Turning it off also drops the picks: nothing would show or undo them any more. */
  setHotSwapEnabled: (enabled: boolean) => void;
  setHotSwapMatchmakingGuard: (enabled: boolean) => void;
  setSquadsIconHud: (enabled: boolean) => void;
  /** Replaces the pick for the same profile and hero. */
  setOwnSkinPick: (pick: OwnSkinPick) => void;
  dropOwnSkinPicks: (picks: readonly OwnSkinPick[]) => void;
  setKeepOwnSkin: (heroKey: string, keep: boolean) => void;
  dismissOffRosterHeroes: (heroKeys: readonly string[]) => void;
  dismissSquadPick: (squadId: string, remoteId: string) => void;
};

export const squadsDeepMergeKeys =
  [] as const satisfies readonly (keyof SquadsState)[];

export const memberReceptionKey = (squadId: string, steamId: string): string =>
  `${squadId}:${steamId}`;

export const squadPickKey = (squadId: string, remoteId: string): string =>
  `${squadId}:${remoteId}`;

export const selectMemberReception = (
  state: Pick<
    SquadsState,
    "memberReception" | "receptionDefault" | "askOnlySquads"
  >,
  squadId: string,
  steamId: string,
): ReceptionMode => {
  const chosen = state.memberReception[memberReceptionKey(squadId, steamId)];
  const mode = chosen ?? state.receptionDefault ?? DEFAULT_RECEPTION_MODE;
  const askFirst =
    state.receptionDefault === null ||
    (chosen === undefined && state.askOnlySquads.includes(squadId));
  return askFirst && mode === "auto" ? "ask" : mode;
};

/** False until the user has answered the first-squad question and, in a squad joined through a stranger's invite, chosen for this member. */
export const selectReceptionAnswered = (
  state: Pick<
    SquadsState,
    "memberReception" | "receptionDefault" | "askOnlySquads"
  >,
  squadId: string,
  steamId: string,
): boolean =>
  state.receptionDefault !== null &&
  (state.memberReception[memberReceptionKey(squadId, steamId)] !== undefined ||
    !state.askOnlySquads.includes(squadId));

/** Squad skins need the app to show NSFW and the user to have opted in for squads. */
export const selectAllowNsfwFromSquads = (
  state: Pick<SquadsState, "allowNsfwFromSquads"> & {
    nsfwSettings: Pick<NSFWSettings, "hideNSFW">;
  },
): boolean => state.allowNsfwFromSquads && !state.nsfwSettings.hideNSFW;

/**
 * Consent given for one server operator: neither sharing, NSFW consent,
 * receiving choices nor the name sent there carries over to another.
 */
const SERVER_SCOPED_DEFAULTS = {
  shareSkins: false,
  showWhenInGame: true,
  allowNsfwFromSquads: false,
  receptionDefault: null,
  onlyWhenOnline: true,
  syncDisplayName: null,
  memberReception: {},
  askOnlySquads: [],
} satisfies Partial<SquadsState>;

export const createSquadsSlice: StateCreator<
  SquadsState,
  [],
  [],
  SquadsState
> = (set) => ({
  syncServerUrl: null,
  ...SERVER_SCOPED_DEFAULTS,
  friendSkinRecords: [],
  dismissedFriendSkins: {},
  mainHeroes: [],
  mainPriorities: {},
  launchMissingSkins: "download",
  downloadInBackground: true,
  hotSwapEnabled: false,
  hotSwapMatchmakingGuard: true,
  squadsIconHud: true,
  ownSkinPicks: [],
  keepOwnSkinHeroes: [],
  dismissedOffRosterHeroes: [],
  dismissedSquadPicks: {},

  // Records stay: they are how the skins friends placed get taken back off.
  // Main heroes and kept heroes stay too: they are preferences, not consent.
  // A swap the old server's approval started is undone, not finished.
  setSyncServerUrl: (url) =>
    set((state) =>
      url === state.syncServerUrl
        ? state
        : {
            syncServerUrl: url,
            ...SERVER_SCOPED_DEFAULTS,
            friendSkinRecords: state.friendSkinRecords.map((record) =>
              record.state === "pending"
                ? { ...record, state: "undoing" }
                : record,
            ),
          },
    ),

  setShareSkins: (share) => set({ shareSkins: share }),

  setShowWhenInGame: (show) => set({ showWhenInGame: show }),

  setAllowNsfwFromSquads: (allow) => set({ allowNsfwFromSquads: allow }),

  setReceptionDefault: (mode) => set({ receptionDefault: mode }),

  setOnlyWhenOnline: (only) => set({ onlyWhenOnline: only }),

  setSyncDisplayName: (name) => set({ syncDisplayName: name }),

  setLaunchMissingSkins: (choice) => set({ launchMissingSkins: choice }),

  setDownloadInBackground: (download) =>
    set({ downloadInBackground: download }),

  setHotSwapEnabled: (enabled) =>
    set(
      enabled
        ? { hotSwapEnabled: true }
        : { hotSwapEnabled: false, ownSkinPicks: [] },
    ),

  setHotSwapMatchmakingGuard: (enabled) =>
    set({ hotSwapMatchmakingGuard: enabled }),

  setSquadsIconHud: (enabled) => set({ squadsIconHud: enabled }),

  setOwnSkinPick: (pick) =>
    set((state) => ({
      ownSkinPicks: [
        ...state.ownSkinPicks.filter(
          (existing) =>
            existing.profileId !== pick.profileId ||
            existing.heroKey !== pick.heroKey,
        ),
        pick,
      ],
    })),

  dropOwnSkinPicks: (picks) =>
    set((state) => ({
      ownSkinPicks: state.ownSkinPicks.filter(
        (kept) =>
          !picks.some(
            (pick) =>
              pick.profileId === kept.profileId &&
              pick.heroKey === kept.heroKey &&
              pick.remoteId === kept.remoteId,
          ),
      ),
    })),

  setKeepOwnSkin: (heroKey, keep) =>
    set((state) => ({
      keepOwnSkinHeroes: [
        ...state.keepOwnSkinHeroes.filter((hero) => hero !== heroKey),
        ...(keep ? [heroKey] : []),
      ],
    })),

  dismissOffRosterHeroes: (heroKeys) =>
    set({ dismissedOffRosterHeroes: [...heroKeys] }),

  dismissSquadPick: (squadId, remoteId) =>
    set((state) => ({
      dismissedSquadPicks: {
        ...state.dismissedSquadPicks,
        [squadPickKey(squadId, remoteId)]: true,
      },
    })),

  setMemberReception: (squadId, steamId, mode) =>
    set((state) => ({
      memberReception: {
        ...state.memberReception,
        [memberReceptionKey(squadId, steamId)]: mode,
      },
    })),

  clearMemberReception: (squadId, steamId) =>
    set((state) => {
      const { [memberReceptionKey(squadId, steamId)]: _dropped, ...rest } =
        state.memberReception;
      return { memberReception: rest };
    }),

  askBeforeReceiving: (squadId) =>
    set((state) => {
      const memberReception = { ...state.memberReception };
      const squadPrefix = memberReceptionKey(squadId, "");
      for (const [key, mode] of Object.entries(memberReception)) {
        if (mode === "auto" && key.startsWith(squadPrefix)) {
          memberReception[key] = "ask";
        }
      }
      return {
        askOnlySquads: [
          ...state.askOnlySquads.filter((id) => id !== squadId),
          squadId,
        ],
        memberReception,
      };
    }),

  saveFriendSkinRecord: (record) =>
    set((state) => ({
      friendSkinRecords: [
        ...state.friendSkinRecords.filter(
          (existing) => !sameRecord(existing, record),
        ),
        record,
      ],
    })),

  dropFriendSkinRecord: (record) =>
    set((state) => ({
      friendSkinRecords: state.friendSkinRecords.filter(
        (existing) => !sameRecord(existing, record),
      ),
    })),

  dismissFriendSkin: (key) =>
    set((state) => ({
      dismissedFriendSkins: { ...state.dismissedFriendSkins, [key]: true },
    })),

  forgetFriendSkinDismissals: (keys) =>
    set((state) => {
      const kept = { ...state.dismissedFriendSkins };
      for (const key of keys) delete kept[key];
      return { dismissedFriendSkins: kept };
    }),

  setMainHeroes: (heroKeys, priorities) =>
    set((state) => {
      const mainHeroes = [...new Set(heroKeys)].slice(0, MAX_MAIN_HEROES);
      return {
        mainHeroes,
        mainPriorities: pruneMainPriorities(
          mainHeroes,
          priorities ?? state.mainPriorities,
        ),
      };
    }),
});
