import { toast } from "@deadlock-mods/ui/components/sonner";
import type { TFunction } from "i18next";
import { getErrorMessage } from "@/lib/errors";
import { isTauriError } from "@/types/tauri";

let shownToastId: string | null = null;

const showUntilAnswered = (
  kind: "error" | "info",
  title: string,
  description: string,
  launchId: number,
) => {
  shownToastId = `launch-failure-${launchId}`;
  toast[kind](title, {
    id: shownToastId,
    description,
    duration: Number.POSITIVE_INFINITY,
  });
};

/** Says why Deadlock didn't start. What the player has to do stays until they close it. */
export const showLaunchFailure = <T>(
  error: T,
  launchId: number,
  t: TFunction,
) => {
  switch (isTauriError(error) ? error.kind : undefined) {
    case "modDataReviewRequired":
      showUntilAnswered(
        "error",
        t("launch.failed.reviewTitle"),
        t("launch.failed.review"),
        launchId,
      );
      return;
    case "launchFromWrapper":
      showUntilAnswered(
        "info",
        t("launch.failed.wrapperTitle"),
        t("launch.failed.wrapper"),
        launchId,
      );
      return;
    case "gameLaunchFailed":
      showUntilAnswered(
        "error",
        t("launch.failed.title"),
        t("launch.failed.steam"),
        launchId,
      );
      return;
    case "crossOverNotFound":
      showUntilAnswered(
        "error",
        t("launch.failed.title"),
        t("errors.crossOverNotFound"),
        launchId,
      );
      return;
    default:
      toast.error(t("launch.failed.title"), {
        description: getErrorMessage(error),
      });
  }
};

/** A new launch makes the last one's failure stale. */
export const dismissLaunchFailure = () => {
  if (shownToastId !== null) toast.dismiss(shownToastId);
  shownToastId = null;
};
