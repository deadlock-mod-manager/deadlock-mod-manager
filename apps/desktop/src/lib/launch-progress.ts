import { toast } from "@deadlock-mods/ui/components/sonner";
import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import i18n from "@/lib/i18n";
import logger from "@/lib/logger";

/** Steps reported by `useLaunch` and the backend `launch-progress` event. */
export type LaunchStep =
  | "randomizingSkins"
  | "randomizingMods"
  | "downloadingSquadSkins"
  | "checkingSquadSkins"
  | "disablingMods"
  | "fixingMods"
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
  /** Set by `cancel` and read by `useLaunch` before it hands off to Steam. */
  cancelled: boolean;
  /** Counts launches, so a late cancellation result can't touch a newer one. */
  attempt: number;
  /** The attempt of the launch in flight; no other launch begins until it finishes. */
  inFlight: number | null;
  /** Cancel requests of this attempt still waiting for the backend. */
  cancelsPending: number;
  /** Once the backend accepts a cancel, no failed request undoes it. */
  cancelAccepted: boolean;
  /** The last cancel request was refused; the overlay shows it by its button. */
  cancelFailed: boolean;
  /** The new launch's attempt, or null while another launch is in flight. */
  begin: () => number | null;
  finish: (attempt: number) => void;
  /** True once this launch was cancelled or a newer one began. */
  isCancelled: (attempt: number) => boolean;
  start: (steps: LaunchStep[], modCount: number) => void;
  /** The randomizer can change how many mods are on after the list started. */
  setModCount: (modCount: number) => void;
  advance: (step: LaunchStep | null) => void;
  hide: () => void;
  cancel: () => Promise<void>;
  /** Leaves the checklist of a newer launch alone. */
  clear: (attempt: number) => void;
};

/** Background squad reception waits while a launch runs, dialogs included, or its checklist shows. */
export const launchHoldsReception = ({
  progress,
  inFlight,
}: Pick<LaunchProgressState, "progress" | "inFlight">): boolean =>
  progress !== null || inFlight !== null;

/** Steps only some launches need, listed once they start, with the step each precedes. */
const OCCASIONAL_STEPS = new Map<LaunchStep, LaunchStep>([
  ["fixingMods", "verifyingMods"],
  ["mergingModData", "writingSearchPaths"],
]);

export const useLaunchProgress = create<LaunchProgressState>()((set, get) => ({
  progress: null,
  cancelled: false,
  attempt: 0,
  cancelsPending: 0,
  cancelAccepted: false,
  cancelFailed: false,
  inFlight: null,
  begin: () => {
    if (get().inFlight !== null) return null;
    const attempt = get().attempt + 1;
    set({
      progress: null,
      cancelled: false,
      cancelAccepted: false,
      cancelFailed: false,
      cancelsPending: 0,
      attempt,
      inFlight: attempt,
    });
    return attempt;
  },
  finish: (attempt) =>
    set(({ inFlight }) => (inFlight === attempt ? { inFlight: null } : {})),
  isCancelled: (attempt) => get().attempt !== attempt || get().cancelled,
  start: (steps, modCount) =>
    set({
      progress: {
        steps,
        current: steps[0] ?? null,
        modCount,
        hidden: false,
      },
    }),
  setModCount: (modCount) =>
    set(({ progress }) =>
      progress ? { progress: { ...progress, modCount } } : {},
    ),
  advance: (step) =>
    set(({ progress }) => {
      if (!progress) return {};
      let steps = progress.steps;
      if (step !== null && !steps.includes(step)) {
        const next = OCCASIONAL_STEPS.get(step);
        const index = next ? steps.indexOf(next) : -1;
        if (index === -1) return {};
        steps = [...steps.slice(0, index), step, ...steps.slice(index)];
      }
      return { progress: { ...progress, steps, current: step } };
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
      cancelFailed: false,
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
      const { attempt: latest, progress } = get();
      if (latest === attempt && progress && !progress.hidden) {
        set({ cancelFailed: true });
      } else {
        toast.error(i18n.t("launch.cancelFailed"));
      }
    }
  },
  clear: (attempt) =>
    set((state) => (state.attempt === attempt ? { progress: null } : {})),
}));
