import type { ModDto } from "@deadlock-mods/shared";
import { toast } from "@deadlock-mods/ui/components/sonner";
import type { TFunction } from "i18next";
import { ModToastCover } from "@/components/toasts/mod-toast-cover";
import { ModToastCovers } from "@/components/toasts/mod-toast-covers";
import type { ToastOutcome } from "@/components/toasts/toast-outcome-badge";
import { resolveUpdateFailures } from "@/lib/mods/batch-update-failures";
import { useBatchUpdateReview } from "@/lib/mods/batch-update-review";
import { usePersistedStore } from "@/lib/store";
import type { BatchUpdateReview } from "@/types/batch-update";
import type { UpdateProgress } from "@/types/mods";

const TOAST_ID = "batch-update";

/** The rest of a cover fills once its mod is done. */
const WORKING_SHARE = 0.85;

const workingCover = (mods: ModDto[], progress: UpdateProgress) => {
  const done = progress.completedMods;
  const current = Math.min(
    Math.max((progress.overallProgress / 100) * mods.length - done, 0),
    1,
  );
  const on = (index: number) => {
    if (index < done) return 1;
    return index === done ? current * WORKING_SHARE : 0;
  };
  return mods.length === 1 ? (
    <ModToastCover mod={mods[0]} on={on(0)} />
  ) : (
    <ModToastCovers current={done % mods.length} mods={mods} on={on} />
  );
};

type IsOn = (mod: ModDto) => boolean;

const settledCover = (
  mods: ModDto[],
  outcome: ToastOutcome,
  isOn: IsOn,
  front = 0,
) =>
  mods.length === 1 ? (
    <ModToastCover
      from={WORKING_SHARE}
      mod={mods[0]}
      on={isOn(mods[0]) ? 1 : 0}
      outcome={outcome}
    />
  ) : (
    <ModToastCovers
      current={front}
      mods={mods}
      on={(index) => (isOn(mods[index]) ? 1 : 0)}
      outcome={outcome}
    />
  );

const describeProgress = (
  mods: ModDto[],
  progress: UpdateProgress,
  t: TFunction,
) => {
  if (progress.isBackingUp) {
    return progress.backupPercentage === undefined
      ? undefined
      : t("downloads.percentage", {
          percentage: Math.round(progress.backupPercentage),
        });
  }
  return mods.length > 1 && progress.currentMod
    ? t("myMods.batchUpdate.position", {
        current: progress.completedMods + 1,
        total: mods.length,
      })
    : undefined;
};

const progressTitle = (progress: UpdateProgress, t: TFunction) => {
  if (progress.isBackingUp) return t("myMods.batchUpdate.backingUp");
  return progress.currentMod
    ? t("myMods.batchUpdate.updatingMod", { name: progress.currentMod })
    : t("myMods.batchUpdate.updating");
};

/**
 * Follows the running update in a toast while its dialog is closed. It listens
 * to the store, so it outlives the page that started the update.
 */
export const followBatchUpdate = (
  mods: ModDto[],
  isDialogOpen: () => boolean,
  t: TFunction,
) => {
  // The previous run's result can still be on screen.
  let shown = true;
  let lastShown = "";

  const hide = () => {
    if (shown) toast.dismiss(TOAST_ID);
    shown = false;
    lastShown = "";
  };

  const sync = () => {
    const progress = usePersistedStore.getState().batchUpdateProgress;
    if (!progress) return;
    if (isDialogOpen()) {
      hide();
      return;
    }
    const title = progressTitle(progress, t);
    const description = describeProgress(mods, progress, t);
    const percent = Math.round(progress.overallProgress);
    const next = [title, description, percent].join("|");
    if (next === lastShown) return;
    lastShown = next;
    shown = true;
    toast.loading(title, {
      id: TOAST_ID,
      description,
      icon: workingCover(mods, progress),
      progress: percent / 100,
    });
  };

  const unsubscribe = usePersistedStore.subscribe((state, previous) => {
    if (state.batchUpdateProgress !== previous.batchUpdateProgress) sync();
  });

  return {
    sync,
    /** Ends with the result toast, or with none when a dialog takes over. */
    finish: (showResult?: () => void) => {
      unsubscribe();
      if (showResult) showResult();
      else hide();
    },
  };
};

export const showBatchUpdateComplete = (
  mods: ModDto[],
  isOn: IsOn,
  t: TFunction,
) => {
  toast.success(t("myMods.batchUpdate.complete"), {
    id: TOAST_ID,
    description:
      mods.length === 1
        ? mods[0].name
        : t("myMods.batchUpdate.updatedCount", { count: mods.length }),
    icon: settledCover(mods, "success", isOn),
  });
};

/** For a run nobody watched: says what is left and offers to deal with it. */
export const showBatchUpdateReview = (
  review: BatchUpdateReview,
  error: string | undefined,
  isOn: IsOn,
  t: TFunction,
) => {
  const mods = review.targets.map((target) => target.mod);
  const succeeded = new Set(review.result?.succeeded);
  const failures = resolveUpdateFailures(review.result?.failed ?? [], mods);
  const waiting = review.result?.selectionRequired ?? [];
  const firstUnfinished = mods.findIndex((mod) => !succeeded.has(mod.remoteId));
  const cover = (outcome: ToastOutcome) =>
    settledCover(mods, outcome, isOn, Math.max(firstUnfinished, 0));
  const action = {
    label: t("myMods.batchUpdate.review"),
    onClick: () => useBatchUpdateReview.getState().show(review),
  };

  if (review.failure) {
    toast.error(t("myMods.batchUpdate.error"), {
      id: TOAST_ID,
      description: error,
      icon: cover("error"),
      action,
    });
    return;
  }

  if (failures.length === 0) {
    toast.warning(
      t("myMods.batchUpdate.choiceNeeded", { count: waiting.length }),
      {
        id: TOAST_ID,
        description: waiting.map((mod) => mod.modName).join(", "),
        icon: cover("warning"),
        action,
      },
    );
    return;
  }

  const names = failures.map((mod) => mod.name).join(", ");
  if (succeeded.size > 0) {
    toast.warning(
      t("myMods.batchUpdate.partialSuccess", {
        succeeded: succeeded.size,
        failed: failures.length,
      }),
      { id: TOAST_ID, description: names, icon: cover("warning"), action },
    );
    return;
  }

  const [first] = failures;
  toast.error(
    failures.length === 1
      ? t("myMods.batchUpdate.failedMod", { name: first.name })
      : t("myMods.batchUpdate.error"),
    {
      id: TOAST_ID,
      description: failures.length === 1 ? first.reason : names,
      icon: cover("error"),
      action,
    },
  );
};
