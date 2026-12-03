import { toast } from "@deadlock-mods/ui/components/sonner";
import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import i18n from "@/lib/i18n";
import logger from "@/lib/logger";

/** Steps reported by `useLaunch` and the backend `launch-progress` event. */
export type LaunchStep =
  | "randomizingSkins"
  | "randomizingMods"
  | "disablingMods"
  | "verifyingMods"
  | "checkingCompatibility"
  | "mergingModData"
  | "writingSearchPaths"
  | "applyingPerformance"
  | "openingSteam"
  | "waitingForGame";

type LaunchProgress = {
  steps: LaunchStep[];
  /** Null once every step has finished. */
  current: LaunchStep | null;
  modCount: number;
  hidden: boolean;
};

type LaunchProgressState = {
  progress: LaunchProgress | null;
  /**
   * True from `begin` until the launch function leaves, including while a
   * dialog has cleared the checklist. Distinct from `progress`.
   */
  active: boolean;
  /** Set by `cancel` and read by `useLaunch` before it hands off to Steam. */
  cancelled: boolean;
  /** Counts launches, so a late cancellation result can't touch a newer one. */
  attempt: number;
  /** Cancel requests of this attempt still waiting for the backend. */
  cancelsPending: number;
  /** Once the backend accepts a cancel, no failed request undoes it. */
  cancelAccepted: boolean;
  begin: () => void;
  /** The launch function has left. Does not hide a checklist still on screen. */
  end: () => void;
  start: (steps: LaunchStep[], modCount: number) => void;
  /** The randomizer can change how many mods are on after the list started. */
  setModCount: (modCount: number) => void;
  advance: (step: LaunchStep | null) => void;
  hide: () => void;
  cancel: () => Promise<void>;
  clear: () => void;
};

/**
 * A launch owns the renderer until it completes or is cancelled. Hiding the
 * checklist, or clearing it so a review dialog can take the screen, does not
 * release a decoded hero.
 */
export const launchOwnsRenderer = (active: boolean): boolean => active;

export const useLaunchProgress = create<LaunchProgressState>()((set, get) => ({
  progress: null,
  active: false,
  cancelled: false,
  attempt: 0,
  cancelsPending: 0,
  cancelAccepted: false,
  begin: () =>
    set(({ attempt }) => ({
      active: true,
      cancelled: false,
      cancelAccepted: false,
      cancelsPending: 0,
      attempt: attempt + 1,
    })),
  end: () => set({ active: false }),
  start: (steps, modCount) =>
    set({
      progress: { steps, current: steps[0] ?? null, modCount, hidden: false },
    }),
  setModCount: (modCount) =>
    set(({ progress }) =>
      progress ? { progress: { ...progress, modCount } } : {},
    ),
  advance: (step) =>
    set(({ progress }) => {
      if (!progress) return {};
      let steps = progress.steps;
      if (step === "mergingModData" && !steps.includes(step)) {
        const check = steps.indexOf("checkingCompatibility");
        if (check === -1) return {};
        steps = [...steps];
        steps.splice(check + 1, 0, step);
      }
      return step === null || steps.includes(step)
        ? { progress: { ...progress, steps, current: step } }
        : {};
    }),
  hide: () =>
    set(({ progress }) =>
      progress ? { progress: { ...progress, hidden: true } } : {},
    ),
  cancel: async () => {
    // Set first, so a launch step that hasn't reached the backend yet stops.
    const attempt = get().attempt;
    set(({ cancelsPending }) => ({
      cancelled: true,
      cancelsPending: cancelsPending + 1,
    }));
    const settle = (accepted: boolean) => {
      if (get().attempt !== attempt) return;
      set(({ cancelsPending, cancelAccepted }) => {
        const pending = cancelsPending - 1;
        if (accepted) {
          return {
            progress: null,
            cancelled: true,
            cancelAccepted: true,
            cancelsPending: pending,
          };
        }
        // The launch keeps running, so its progress stays visible for a
        // retry; a request still in flight or one already accepted keeps
        // the cancellation in place.
        return {
          cancelled: cancelAccepted || pending > 0,
          cancelsPending: pending,
        };
      });
    };
    try {
      await invoke<void>("cancel_launch");
      settle(true);
    } catch (error) {
      settle(false);
      logger
        .withMetadata({ step: get().progress?.current })
        .withError(error)
        .error("Failed to cancel launch");
      toast.error(i18n.t("launch.cancelFailed"));
    }
  },
  clear: () => set({ progress: null }),
}));
