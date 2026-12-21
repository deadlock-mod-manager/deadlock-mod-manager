import type { StateCreator } from "zustand";
import type { State } from "..";

export type ScrollState = {
  scrollPositions: Record<string, number>;
  setScrollPosition: (key: string, position: number) => void;
  getScrollPosition: (key: string) => number;
  clearScrollPosition: (key: string) => void;
};

export const scrollDeepMergeKeys =
  [] as const satisfies readonly (keyof ScrollState)[];

export const createScrollSlice: StateCreator<State, [], [], ScrollState> = (
  set,
  get,
) => ({
  scrollPositions: {},

  setScrollPosition: (key: string, position: number) => {
    set((state) => {
      if (state.scrollPositions[key] === position) return state;
      return {
        scrollPositions: {
          ...state.scrollPositions,
          [key]: position,
        },
      };
    });
  },

  getScrollPosition: (key: string) => {
    return get().scrollPositions[key] || 0;
  },

  clearScrollPosition: (key: string) => {
    set((state) => {
      if (!(key in state.scrollPositions)) return state;
      const newPositions = { ...state.scrollPositions };
      delete newPositions[key];
      return { scrollPositions: newPositions };
    });
  },
});
