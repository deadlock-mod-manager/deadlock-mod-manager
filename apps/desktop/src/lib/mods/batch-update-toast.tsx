import type { ModDto } from "@deadlock-mods/shared";
import { toast } from "@deadlock-mods/ui/components/sonner";
import type { TFunction } from "i18next";
import { ModToastCover } from "@/components/toasts/mod-toast-cover";
import { ModToastCovers } from "@/components/toasts/mod-toast-covers";
import type { ToastOutcome } from "@/components/toasts/toast-outcome-badge";
import { notifyDesktop } from "@/lib/desktop-notifications";
import { hideToastAction } from "@/lib/hide-toast-action";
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
  let hiddenByUser = false;

  const hide = () => {
    if (shown) toast.dismiss(TOAST_ID);
    shown = false;
    lastShown = "";
  };

  const sync = () => {
    const progress = usePersistedStore.getState().batchUpdateProgress;
    if (!progress) return;
    if (isDialogOpen()) {
      hiddenByUser = false;
      hide();
      return;
    }
    if (hiddenByUser) return;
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
      cancel: hideToastAction(() => {
        hiddenByUser = true;
        shown = false;
      }),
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

const describeComplete = (mods: ModDto[], t: TFunction) => ({
  title: t("myMods.batchUpdate.complete"),
  description:
    mods.length === 1
      ? mods[0].name
      : t("myMods.batchUpdate.updatedCount", { count: mods.length }),
});

interface ReviewDescription {
  outcome: "error" | "warning";
  title: string;
  description?: string;
}

const describeReview = (
  { targets, result, failure }: BatchUpdateReview,
  error: string | undefined,
  t: TFunction,
): ReviewDescription => {
  if (failure) {
    return {
      outcome: "error",
      title: t("myMods.batchUpdate.error"),
      description: error,
    };
  }
  const waiting = result?.selectionRequired ?? [];
  const failures = resolveUpdateFailures(
    result?.failed ?? [],
    targets.map((target) => target.mod),
  );
  if (failures.length === 0) {
    return {
      outcome: "warning",
      title: t("myMods.batchUpdate.choiceNeeded", { count: waiting.length }),
      description: waiting.map((mod) => mod.modName).join(", "),
    };
  }
  const names = failures.map((mod) => mod.name).join(", ");
  const succeeded = result?.succeeded.length ?? 0;
  if (succeeded > 0) {
    return {
      outcome: "warning",
      title: t("myMods.batchUpdate.partialSuccess", {
        succeeded,
        failed: failures.length,
      }),
      description: names,
    };
  }
  const [first] = failures;
  return failures.length === 1
    ? {
        outcome: "error",
        title: t("myMods.batchUpdate.failedMod", { name: first.name }),
        description: first.reason,
      }
    : {
        outcome: "error",
        title: t("myMods.batchUpdate.error"),
        description: names,
      };
};

export const showBatchUpdateComplete = (
  mods: ModDto[],
  isOn: IsOn,
  t: TFunction,
) => {
  const { title, description } = describeComplete(mods, t);
  toast.success(title, {
    id: TOAST_ID,
    description,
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
  const firstUnfinished = mods.findIndex((mod) => !succeeded.has(mod.remoteId));
  const { outcome, title, description } = describeReview(review, error, t);
  toast[outcome](title, {
    id: TOAST_ID,
    description,
    icon: settledCover(mods, outcome, isOn, Math.max(firstUnfinished, 0)),
    action: {
      label: t("myMods.batchUpdate.review"),
      onClick: () => useBatchUpdateReview.getState().show(review),
    },
  });
};

/** Also for a run whose result is waiting in its dialog, which shows no toast. */
export const notifyBatchUpdate = (
  review: BatchUpdateReview,
  error: string | undefined,
  t: TFunction,
) => {
  const { failure, result, targets } = review;
  const isComplete =
    !failure && !result?.failed.length && !result?.selectionRequired.length;
  if (isComplete) {
    const { title, description } = describeComplete(
      targets.map((target) => target.mod),
      t,
    );
    notifyDesktop({ key: TOAST_ID, title, body: description });
    return;
  }
  const { title, description } = describeReview(review, error, t);
  notifyDesktop({ key: TOAST_ID, title, body: description });
};
