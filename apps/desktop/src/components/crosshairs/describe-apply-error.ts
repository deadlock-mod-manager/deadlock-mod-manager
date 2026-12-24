import type { TFunction } from "i18next";
import { getErrorMessage } from "@/lib/errors";
import { isGameRunningError } from "@/lib/game-guard";

interface ApplyErrorMessage {
  title: string;
  description?: string;
}

export const describeApplyError = (
  error: Error,
  t: TFunction,
): ApplyErrorMessage =>
  isGameRunningError(error)
    ? { title: t("crosshairs.stopGameBeforeChange") }
    : {
        title: t("crosshairs.form.applyError"),
        description: getErrorMessage(error),
      };
