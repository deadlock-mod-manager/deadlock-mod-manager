import { useMutationState } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { BISECT_MUTATION_KEY, ROUND_CHANGED } from "@/lib/bisect/constants";
import {
  GameRunningError,
  ModSwitchError,
  OutdatedSessionError,
  ProfileMismatchError,
  RestoreIncompleteError,
} from "@/lib/bisect/errors";
import { isGameRunningError } from "@/lib/game-guard";
import { usePersistedStore } from "@/lib/store";
import type { BisectSession } from "@/lib/store/slices/bisect";

type BisectFeedback = {
  tone: "error" | "note";
  title: string;
  description?: string;
};

/**
 * How the last search action ended. Read from the mutation cache, because the
 * dialog that started an action can close before it settles.
 */
export const useBisectFeedback = (
  session: BisectSession | null,
): BisectFeedback | null => {
  const { t } = useTranslation();
  const activeProfileId = usePersistedStore((state) => state.activeProfileId);
  const last = useMutationState({
    filters: { mutationKey: BISECT_MUTATION_KEY },
    select: (mutation) => mutation.state,
  }).at(-1);

  if (!session || !last) return null;
  if (last.status === "success") {
    return last.data === ROUND_CHANGED && session.stage === "ready"
      ? { tone: "note", title: t("bisect.toasts.roundChanged") }
      : null;
  }
  if (last.status !== "error") return null;

  const { error } = last;
  // The recovery banner already says the search is outdated.
  if (error instanceof OutdatedSessionError) return null;
  if (error instanceof ProfileMismatchError) {
    return session.profileId === activeProfileId
      ? null
      : { tone: "error", title: t("bisect.toasts.wrongProfile") };
  }
  if (error instanceof GameRunningError || isGameRunningError(error)) {
    return { tone: "error", title: t("bisect.toasts.gameRunning") };
  }
  if (error instanceof RestoreIncompleteError) {
    return {
      tone: "error",
      title: t("bisect.toasts.restoreFailedTitle"),
      description: t("bisect.toasts.restoreIncomplete", {
        names: error.modNames.join(", "),
      }),
    };
  }
  if (session.stage === "restoring") {
    return {
      tone: "error",
      title: t("bisect.toasts.restoreFailedTitle"),
      description:
        error instanceof ModSwitchError
          ? t("bisect.toasts.restoreSwitchFailed", { name: error.modName })
          : t("bisect.toasts.restoreFailed"),
    };
  }
  return {
    tone: "error",
    title:
      error instanceof ModSwitchError
        ? t("bisect.toasts.switchFailed", { name: error.modName })
        : t("bisect.toasts.stepFailed"),
  };
};
