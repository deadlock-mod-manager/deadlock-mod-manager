import { Button } from "@deadlock-mods/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { toast } from "@deadlock-mods/ui/components/sonner";
import {
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  Wrench,
} from "@deadlock-mods/ui/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { RepairPlanProgressStatus } from "@/components/mod-health/repair-plan-progress";
import { InlineMessage } from "@/components/shared/inline-message";
import { invokeRepairPlan } from "@/hooks/use-mod-health";
import { getErrorMessage } from "@/lib/errors";
import logger from "@/lib/logger";
import {
  compatibilityResolutions,
  compatibilityRepairSummary,
  type LocalizationOverlayApplyResult,
} from "@/lib/mods/compatibility";
import { invalidateModHealth } from "@/lib/mods/mod-health-queries";
import { usePersistedStore } from "@/lib/store";
import {
  type LocalizationChoice,
  LocalizationConflictReview,
  type LocalizationOverlayAnalysis,
} from "./localization-conflict-review";

interface CompatibilityReviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  profileFolder: string | null;
  enabled: boolean;
  gameRunning: boolean;
  launchAfterApply?: boolean;
  onApplied?: () => void;
}

export function CompatibilityReviewDialog({
  open,
  onOpenChange,
  profileFolder,
  enabled,
  gameRunning,
  launchAfterApply = false,
  onApplied,
}: CompatibilityReviewDialogProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const mods = usePersistedStore((state) => state.localMods);
  const inputs = mods.map((mod) => ({
    id: mod.remoteId,
    status: mod.status,
    vpks: mod.installedVpks,
    order: mod.installOrder,
  }));
  const analysis = useQuery({
    queryKey: ["mod-compatibility-analysis", profileFolder, inputs],
    queryFn: () =>
      invokeRepairPlan<LocalizationOverlayAnalysis>(
        "analyze_localization_overlay",
        { profileFolder },
      ),
    enabled: open,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const scope = JSON.stringify([
    profileFolder,
    inputs,
    analysis.data?.reviewFingerprint,
  ]);
  const [selection, setSelection] = useState<{
    scope: string;
    choices: Record<string, LocalizationChoice>;
  }>({ scope, choices: {} });
  const choices = selection.scope === scope ? selection.choices : {};
  const resolutions = analysis.data
    ? compatibilityResolutions(analysis.data, choices)
    : [];
  const resolvedAnalysis = useQuery({
    queryKey: [
      "mod-compatibility-resolved-analysis",
      profileFolder,
      inputs,
      analysis.dataUpdatedAt,
      resolutions,
    ],
    queryFn: () =>
      invoke<LocalizationOverlayAnalysis>("analyze_localization_overlay", {
        profileFolder,
        resolutions,
      }),
    enabled: open && !!analysis.data && resolutions.length > 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const review = resolutions.length > 0 ? resolvedAnalysis : analysis;
  const apply = useMutation({
    mutationFn: async () => {
      if (!review.data) return;
      return invokeRepairPlan<LocalizationOverlayApplyResult>(
        "apply_localization_overlay",
        {
          profileFolder,
          expectedFingerprint: review.data.reviewFingerprint,
          resolutions: compatibilityResolutions(review.data, choices),
        },
      );
    },
    onSuccess: () => {
      toast.success(
        t(
          launchAfterApply
            ? "myMods.compatibility.appliedLaunching"
            : "myMods.compatibility.applied",
        ),
      );
      setSelection({ scope, choices: {} });
      onApplied?.();
      onOpenChange(false);
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).error("Failed to apply the compatibility fix");
    },
    onSettled: () => invalidateModHealth(queryClient),
  });
  const modNames = new Map(mods.map((mod) => [mod.remoteId, mod.name]));
  const repairSummary = review.data
    ? compatibilityRepairSummary(review.data)
    : null;
  const showApply = launchAfterApply || !!repairSummary?.hasChanges;
  const changeOpen = (next: boolean) => {
    if (apply.isPending) return;
    if (!next) {
      setSelection({ scope, choices: {} });
      apply.reset();
    }
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className='flex max-h-[80vh] max-w-2xl flex-col overflow-hidden'>
        <DialogHeader className='shrink-0 space-y-2 pr-8'>
          <div className='flex items-center gap-3 text-left'>
            <span className='flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary ring-1 ring-primary/15'>
              <ShieldCheck aria-hidden className='size-4' />
            </span>
            <div className='min-w-0 space-y-0.5'>
              <DialogTitle className='text-lg leading-6 tracking-tight'>
                {t("myMods.compatibility.title")}
              </DialogTitle>
              <DialogDescription className='text-xs leading-4'>
                {t("myMods.compatibility.reviewDescription")}
              </DialogDescription>
            </div>
          </div>
          {launchAfterApply ? (
            <p className='text-muted-foreground text-xs'>
              {t("myMods.compatibility.launchReviewDescription")}
            </p>
          ) : null}
          {gameRunning ? (
            <p className='text-muted-foreground text-sm'>
              {t("myMods.compatibility.closeGame")}
            </p>
          ) : null}
        </DialogHeader>
        {analysis.isFetching || review.isFetching ? (
          <div className='flex flex-col gap-3 py-8'>
            <div
              role='status'
              className='flex items-center gap-2 text-muted-foreground text-sm'>
              <Loader2 aria-hidden className='size-4 animate-spin' />
              {t("myMods.compatibility.checking")}
            </div>
            {analysis.isFetching ? <RepairPlanProgressStatus /> : null}
          </div>
        ) : analysis.isError || review.isError ? (
          <div role='alert' className='space-y-3 py-4 text-sm'>
            <p>{t("myMods.compatibility.checkFailed")}</p>
            <p className='text-muted-foreground'>
              {getErrorMessage(analysis.error ?? review.error)}
            </p>
            <Button
              variant='outline'
              icon={<RefreshCw className='h-4 w-4' />}
              onClick={() =>
                analysis.isError ? analysis.refetch() : review.refetch()
              }>
              {t("myMods.compatibility.retry")}
            </Button>
          </div>
        ) : review.data ? (
          <LocalizationConflictReview
            analysis={review.data}
            choices={choices}
            modNames={modNames}
            onChoiceChange={(key, choice) =>
              setSelection({ scope, choices: { ...choices, [key]: choice } })
            }
          />
        ) : null}
        {apply.isPending ? (
          <RepairPlanProgressStatus className='shrink-0 pb-1' />
        ) : null}
        {showApply ? (
          <p className='text-muted-foreground text-xs'>
            {t("myMods.compatibility.repairDestination")}
          </p>
        ) : null}
        {apply.isError ? (
          <InlineMessage
            className='shrink-0'
            description={getErrorMessage(apply.error)}
            title={t("modOrdering.localization.applyFailed")}
          />
        ) : null}
        <DialogFooter className='shrink-0 border-t pt-4'>
          <Button
            variant='outline'
            disabled={apply.isPending}
            onClick={() => changeOpen(false)}>
            {t(showApply ? "common.close" : "myMods.compatibility.done")}
          </Button>
          {showApply ? (
            <Button
              disabled={
                !enabled ||
                !review.data ||
                analysis.isFetching ||
                analysis.isError ||
                review.isFetching ||
                review.isError ||
                gameRunning
              }
              isLoading={apply.isPending}
              icon={
                launchAfterApply ? (
                  <Play className='h-4 w-4' />
                ) : (
                  <Wrench className='h-4 w-4' />
                )
              }
              onClick={() => apply.mutate()}>
              {launchAfterApply
                ? t("myMods.compatibility.applyAndLaunch")
                : repairSummary && repairSummary.repairCount > 0
                  ? t("myMods.compatibility.applyRepairs", {
                      count: repairSummary.repairCount,
                    })
                  : t("myMods.compatibility.apply")}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
