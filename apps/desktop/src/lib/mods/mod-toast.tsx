import type { ModDto } from "@deadlock-mods/shared";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { ModToastCover } from "@/components/toasts/mod-toast-cover";
import type { ToastOutcome } from "@/components/toasts/toast-outcome-badge";

/** How far the cover fills while working. The outcome fills or drains the rest. */
const WORKING_SHARE = 0.85;

interface WorkingOptions {
  description?: string;
  /** Finished share of the work, 0 to 1. */
  progress?: number;
}

interface OutcomeOptions {
  description?: string;
  /** Whether the mod is on now. */
  isOn?: boolean;
}

interface FailureOptions extends OutcomeOptions {
  action?: NonNullable<Parameters<typeof toast.error>[1]>["action"];
}

interface NoticeOptions extends OutcomeOptions {
  duration?: number;
  onDismiss?: () => void;
}

/**
 * One toast about one mod. Each step and the outcome replace what was shown
 * under `id`. `cover` says whether the work turns the mod on, or leaves it on
 * or off as it already is.
 */
export const createModToast = (
  id: string,
  mod: ModDto,
  cover: "turnsOn" | "on" | "off" = "turnsOn",
) => {
  const wasOn = cover === "on";

  const settledCover = (isOn: boolean, outcome: ToastOutcome) => (
    <ModToastCover
      from={cover === "turnsOn" ? WORKING_SHARE : undefined}
      mod={mod}
      on={isOn ? 1 : 0}
      outcome={outcome}
    />
  );

  return {
    working: (title: string, { description, progress }: WorkingOptions = {}) =>
      toast.loading(title, {
        id,
        description,
        progress,
        icon: (
          <ModToastCover
            mod={mod}
            on={
              cover === "turnsOn"
                ? (progress ?? 0) * WORKING_SHARE
                : Number(wasOn)
            }
          />
        ),
      }),
    succeeded: (
      title: string,
      { description, isOn = cover !== "off" }: OutcomeOptions = {},
    ) =>
      toast.success(title, {
        id,
        description,
        icon: settledCover(isOn, "success"),
      }),
    failed: (
      title: string,
      { description, isOn = wasOn, action }: FailureOptions = {},
    ) =>
      toast.error(title, {
        id,
        description,
        action,
        icon: settledCover(isOn, "error"),
      }),
    /** An ending that is neither a success nor a failure, such as a cancel. */
    notice: (title: string, { isOn = wasOn, ...options }: NoticeOptions = {}) =>
      toast.info(title, {
        ...options,
        id,
        icon: <ModToastCover mod={mod} on={Number(isOn)} />,
      }),
    dismiss: () => toast.dismiss(id),
  };
};
