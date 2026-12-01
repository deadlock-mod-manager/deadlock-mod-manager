import type { StateCreator } from "zustand";

export type SyncServerState = {
  syncServerUrl: string | null;
  /** The name last sent to `syncServerUrl`; null until one is. */
  syncDisplayName: string | null;
  setSyncServerUrl: (url: string | null) => void;
  setSyncDisplayName: (name: string) => void;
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
  syncDisplayName: null,

  // The name was sent to one server operator, so it does not carry over to another.
  setSyncServerUrl: (url) =>
    set((state) =>
      url === state.syncServerUrl
        ? state
        : { syncServerUrl: url, syncDisplayName: null },
    ),

  setSyncDisplayName: (name) => set({ syncDisplayName: name }),
});
