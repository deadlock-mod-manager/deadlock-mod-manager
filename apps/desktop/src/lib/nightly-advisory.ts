import { create } from "zustand";

const DISMISSED_KEY = "dismissedNightlyAdvisory";

export const wasNightlyAdvisoryDismissed = (stableVersion: string) =>
  localStorage.getItem(DISMISSED_KEY) === stableVersion;

type NightlyAdvisoryState = {
  stableVersion: string | null;
  show: (stableVersion: string) => void;
  dismiss: () => void;
};

export const useNightlyAdvisoryDialog = create<NightlyAdvisoryState>()(
  (set, get) => ({
    stableVersion: null,
    show: (stableVersion) => set({ stableVersion }),
    dismiss: () => {
      const { stableVersion } = get();
      if (stableVersion) localStorage.setItem(DISMISSED_KEY, stableVersion);
      set({ stableVersion: null });
    },
  }),
);
