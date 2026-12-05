import type { StateCreator } from "zustand";

export type SyncServerState = {
  syncServerUrl: string | null;
  setSyncServerUrl: (url: string | null) => void;
};

export const syncServerDeepMergeKeys =
  [] as const satisfies readonly (keyof SyncServerState)[];

export const createSyncServerSlice: StateCreator<
  SyncServerState,
  [],
  [],
  SyncServerState
> = (set) => ({
  syncServerUrl: null,

  setSyncServerUrl: (url) => set({ syncServerUrl: url }),
});
