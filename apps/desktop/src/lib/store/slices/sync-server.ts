import { MAX_MAIN_HEROES, type NSFWSettings } from "@deadlock-mods/shared";
import type { StateCreator } from "zustand";
import {
  type MainHeroPriority,
  type MainPriorities,
  pruneMainPriorities,
} from "@/lib/squads/main-priorities";
import type { ProvenanceRecord } from "@/lib/squads/provenance";

export type SyncServerState = {
  syncServerUrl: string | null;
  shareSkins: boolean;
  /** Squad members see a playing badge while the game runs; off leaves them only the online dot. */
  showWhenInGame: boolean;
  allowNsfwFromSquads: boolean;
  /** The name last sent to `syncServerUrl`; null until one is. */
  syncDisplayName: string | null;
  /** Friend skins placed in each profile, saved before their files change. */
  friendSkinRecords: ProvenanceRecord[];
  /** Hero keys the user plays; when any are set, only their skins are published. Empty means every hero. */
  mainHeroes: string[];
  /** Raised tiers of `mainHeroes`; a main not listed is at the default tier. */
  mainPriorities: Record<string, MainHeroPriority>;
  /** Heroes outside the roster the user was last warned about; a hero not listed brings the warning back. */
  dismissedOffRosterHeroes: string[];
  /** `squadPickKey`s of squad picks the user ignored. */
  dismissedSquadPicks: Record<string, true>;
  setSyncServerUrl: (url: string | null) => void;
  setShareSkins: (share: boolean) => void;
  setShowWhenInGame: (show: boolean) => void;
  setSyncDisplayName: (name: string) => void;
  /** Omitting `priorities` keeps the tiers of the heroes that stay. */
  setMainHeroes: (
    heroKeys: readonly string[],
    priorities?: MainPriorities,
  ) => void;
  dismissOffRosterHeroes: (heroKeys: readonly string[]) => void;
  dismissSquadPick: (squadId: string, remoteId: string) => void;
};

export const syncServerDeepMergeKeys =
  [] as const satisfies readonly (keyof SyncServerState)[];

export const squadPickKey = (squadId: string, remoteId: string): string =>
  `${squadId}:${remoteId}`;

/** Squad skins need the app to show NSFW and the user to have opted in for squads. */
export const selectAllowNsfwFromSquads = (
  state: Pick<SyncServerState, "allowNsfwFromSquads"> & {
    nsfwSettings: Pick<NSFWSettings, "hideNSFW">;
  },
): boolean => state.allowNsfwFromSquads && !state.nsfwSettings.hideNSFW;

export const createSyncServerSlice: StateCreator<
  SyncServerState,
  [],
  [],
  SyncServerState
> = (set) => ({
  syncServerUrl: null,
  shareSkins: false,
  showWhenInGame: true,
  allowNsfwFromSquads: false,
  syncDisplayName: null,
  friendSkinRecords: [],
  mainHeroes: [],
  mainPriorities: {},
  dismissedOffRosterHeroes: [],
  dismissedSquadPicks: {},

  // Consent was given for one server operator, so neither sharing, NSFW
  // consent nor the name sent there carries over to another.
  // Main heroes stay: they are preferences, not consent.
  setSyncServerUrl: (url) =>
    set((state) =>
      url === state.syncServerUrl
        ? state
        : {
            syncServerUrl: url,
            shareSkins: false,
            showWhenInGame: true,
            allowNsfwFromSquads: false,
            syncDisplayName: null,
          },
    ),

  setShareSkins: (share) => set({ shareSkins: share }),

  setShowWhenInGame: (show) => set({ showWhenInGame: show }),

  setSyncDisplayName: (name) => set({ syncDisplayName: name }),

  dismissOffRosterHeroes: (heroKeys) =>
    set({ dismissedOffRosterHeroes: [...heroKeys] }),

  dismissSquadPick: (squadId, remoteId) =>
    set((state) => ({
      dismissedSquadPicks: {
        ...state.dismissedSquadPicks,
        [squadPickKey(squadId, remoteId)]: true,
      },
    })),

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
