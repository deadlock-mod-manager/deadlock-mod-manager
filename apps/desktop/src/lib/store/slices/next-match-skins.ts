import type { StateCreator } from "zustand";
import type { ProfileId } from "@/types/profiles";

/** A null mod selects the game's default look. */
export type OwnSkinPick = {
  profileId: ProfileId;
  heroKey: string;
  remoteId: string | null;
};

export type NextMatchSkinsState = {
  hotSwapEnabled: boolean;
  hotSwapMatchmakingGuard: boolean;
  squadsIconHud: boolean;
  /** Next-match skins also replace the hero cards the game itself shows. */
  squadsNativeCards: boolean;
  ownSkinPicks: OwnSkinPick[];
  setHotSwapEnabled: (enabled: boolean) => void;
  setHotSwapMatchmakingGuard: (enabled: boolean) => void;
  setSquadsIconHud: (enabled: boolean) => void;
  setSquadsNativeCards: (enabled: boolean) => void;
  setOwnSkinPick: (pick: OwnSkinPick) => void;
  dropOwnSkinPicks: (picks: readonly OwnSkinPick[]) => void;
};

export const createNextMatchSkinsSlice: StateCreator<
  NextMatchSkinsState & { activeProfileId: ProfileId; isSwitching: boolean },
  [],
  [],
  NextMatchSkinsState
> = (set) => ({
  hotSwapEnabled: false,
  hotSwapMatchmakingGuard: true,
  squadsIconHud: false,
  squadsNativeCards: false,
  ownSkinPicks: [],

  setHotSwapEnabled: (enabled) =>
    set(
      enabled
        ? { hotSwapEnabled: true }
        : { hotSwapEnabled: false, ownSkinPicks: [] },
    ),

  setHotSwapMatchmakingGuard: (enabled) =>
    set({ hotSwapMatchmakingGuard: enabled }),

  setSquadsIconHud: (enabled) => set({ squadsIconHud: enabled }),

  setSquadsNativeCards: (enabled) => set({ squadsNativeCards: enabled }),

  setOwnSkinPick: (pick) =>
    set((state) => {
      if (state.isSwitching || state.activeProfileId !== pick.profileId) {
        return state;
      }
      return {
        ownSkinPicks: [
          ...state.ownSkinPicks.filter(
            (existing) => existing.heroKey !== pick.heroKey,
          ),
          pick,
        ],
      };
    }),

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
});
