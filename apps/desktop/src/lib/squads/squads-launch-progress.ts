import { create } from "zustand";
import type { SquadSkinsOutcome } from "./squads-launch.types";

type SquadsLaunchProgressState = {
  /** What the squad skins step found; null until it finishes. */
  skins: SquadSkinsOutcome | null;
  /** Friends' skins downloaded so far before the launch. */
  download: { done: number; total: number };
  /** The friends' skins the launch waits for, and what ends the wait without ending the launch. */
  wait: { remoteIds: readonly string[]; stop: AbortController } | null;
  /** Each checklist that shows the Squads steps starts from this. */
  reset: () => void;
  setSkins: (outcome: SquadSkinsOutcome) => void;
  setDownload: (done: number, total: number) => void;
  /** Aborts once the player launches without the skins; they keep downloading. */
  waitFor: (remoteIds: readonly string[]) => AbortSignal;
  launchWithout: () => void;
};

/** The Squads steps of the launch checklist. */
export const useSquadsLaunchProgress = create<SquadsLaunchProgressState>()(
  (set, get) => ({
    skins: null,
    download: { done: 0, total: 0 },
    wait: null,
    reset: () =>
      set({ skins: null, download: { done: 0, total: 0 }, wait: null }),
    setSkins: (skins) => set({ skins }),
    setDownload: (done, total) => set({ download: { done, total } }),
    waitFor: (remoteIds) => {
      const stop = new AbortController();
      set({ wait: { remoteIds, stop } });
      return stop.signal;
    },
    launchWithout: () => get().wait?.stop.abort(),
  }),
);
