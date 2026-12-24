import { ValidationError } from "@deadlock-mods/common/client-errors";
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
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { RepairPlanProgressStatus } from "@/components/mod-health/repair-plan-progress";
import { InlineMessage } from "@/components/shared/inline-message";
import { invokeRepairPlan } from "@/hooks/use-mod-health";
import { getErrorMessage } from "@/lib/errors";
import logger from "@/lib/logger";
import {
  compatibilityRepairSummary,
  compatibilityResolutions,
  compiledDataResolutions,
  hydrateSavedChoices,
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
  const inputs = useMemo(
    () =>
      mods.map((mod) => ({
        id: mod.remoteId,
        status: mod.status,
        vpks: mod.installedVpks,
        order: mod.installOrder,
      })),
    [mods],
  );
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
  const scope = `${profileFolder ?? ""}::${analysis.data?.reviewFingerprint ?? ""}`;
  const savedChoices = useMemo(
    () => (analysis.data ? hydrateSavedChoices(analysis.data) : {}),
    [analysis.data],
  );
  const [selection, setSelection] = useState<{
    scope: string;
    choices: Record<string, LocalizationChoice>;
  } | null>(null);
  const choices =
    selection && selection.scope === scope ? selection.choices : savedChoices;
  // Only compiled-data conflict picks can change downstream vdata repairs and
  // warnings; text-only conflict edits skip unnecessary IPC re-analysis.
  const dataResolutions = useMemo(
    () =>
      analysis.data ? compiledDataResolutions(analysis.data, choices) : [],
    [analysis.data, choices],
  );
  const resolvedAnalysis = useQuery({
    queryKey: [
      "mod-compatibility-resolved-analysis",
      profileFolder,
      analysis.data?.reviewFingerprint,
      analysis.dataUpdatedAt,
      dataResolutions,
    ],
    queryFn: () =>
      invokeRepairPlan<LocalizationOverlayAnalysis>(
        "analyze_localization_overlay",
        {
          profileFolder,
          resolutions: dataResolutions,
        },
      ),
    enabled: open && !!analysis.data && dataResolutions.length > 0,
    placeholderData: keepPreviousData,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const matchingResolvedAnalysis =
    resolvedAnalysis.data &&
    analysis.data &&
    resolvedAnalysis.data.reviewFingerprint === analysis.data.reviewFingerprint
      ? resolvedAnalysis.data
      : undefined;
  const inputsChanged =
    resolvedAnalysis.isSuccess &&
    !resolvedAnalysis.isPlaceholderData &&
    !matchingResolvedAnalysis;
  const { refetch: refetchAnalysis } = analysis;
  useEffect(() => {
    if (inputsChanged) void refetchAnalysis();
  }, [inputsChanged, refetchAnalysis]);
  const activeAnalysis =
    dataResolutions.length > 0
      ? (matchingResolvedAnalysis ?? analysis.data)
      : analysis.data;
  const apply = useMutation({
    mutationFn: async () => {
      if (!activeAnalysis) {
        throw new ValidationError(
          "Compatibility analysis is not ready yet. Retry compatibility review.",
        );
      }
      return invokeRepairPlan<LocalizationOverlayApplyResult>(
        "apply_localization_overlay",
        {
          profileFolder,
          expectedFingerprint: activeAnalysis.reviewFingerprint,
          resolutions: compatibilityResolutions(activeAnalysis, choices),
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
      setSelection(null);
      onApplied?.();
      onOpenChange(false);
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).error("Failed to apply the compatibility fix");
      const message = getErrorMessage(error);
      if (
        message.includes("changed since compatibility review") ||
        message.includes("changed while preparing") ||
        message.includes("changed while writing")
      ) {
        setSelection(null);
        void analysis.refetch();
      }
    },
    onSettled: () => invalidateModHealth(queryClient),
  });
  const modNames = useMemo(
    () => new Map(mods.map((mod) => [mod.remoteId, mod.name])),
    [mods],
  );
  const repairSummary = useMemo(
    () => (activeAnalysis ? compatibilityRepairSummary(activeAnalysis) : null),
    [activeAnalysis],
  );
  const showApply = launchAfterApply || !!repairSummary?.hasChanges;
  const changeOpen = (next: boolean) => {
    if (apply.isPending) return;
    if (!next) {
      setSelection(null);
      apply.reset();
    }
    onOpenChange(next);
  };
  const updateChoices = (nextChoices: Record<string, LocalizationChoice>) => {
    setSelection({ scope, choices: nextChoices });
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
        {analysis.isFetching ? (
          <div className='flex flex-col gap-3 py-8'>
            <div
              role='status'
              className='flex items-center gap-2 text-muted-foreground text-sm'>
              <Loader2 aria-hidden className='size-4 animate-spin' />
              {t("myMods.compatibility.checking")}
            </div>
            <RepairPlanProgressStatus />
          </div>
        ) : analysis.isError ? (
          <div role='alert' className='space-y-3 py-4 text-sm'>
            <p>{t("myMods.compatibility.checkFailed")}</p>
            <p className='text-muted-foreground'>
              {getErrorMessage(analysis.error)}
            </p>
            <Button
              variant='outline'
              icon={<RefreshCw className='h-4 w-4' />}
              onClick={() => analysis.refetch()}>
              {t("myMods.compatibility.retry")}
            </Button>
          </div>
        ) : activeAnalysis ? (
          <>
            {dataResolutions.length > 0 && resolvedAnalysis.isError ? (
              <div
                role='alert'
                className='flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs'>
                <p className='text-destructive'>
                  {getErrorMessage(resolvedAnalysis.error)}
                </p>
                <Button
                  size='sm'
                  variant='outline'
                  icon={<RefreshCw className='h-3.5 w-3.5' />}
                  onClick={() => resolvedAnalysis.refetch()}>
                  {t("myMods.compatibility.retry")}
                </Button>
              </div>
            ) : dataResolutions.length > 0 && resolvedAnalysis.isFetching ? (
              <div
                role='status'
                className='flex shrink-0 items-center gap-2 text-muted-foreground text-xs'>
                <Loader2 aria-hidden className='size-3.5 animate-spin' />
                {t("myMods.compatibility.checking")}
              </div>
            ) : null}
            <LocalizationConflictReview
              analysis={activeAnalysis}
              choices={choices}
              modNames={modNames}
              onChoiceChange={(key, choice) =>
                updateChoices({ ...choices, [key]: choice })
              }
              onBulkChoiceChange={(updates) =>
                updateChoices({ ...choices, ...updates })
              }
            />
          </>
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
                !activeAnalysis ||
                analysis.isFetching ||
                analysis.isError ||
                (dataResolutions.length > 0 &&
                  (resolvedAnalysis.isFetching ||
                    resolvedAnalysis.isError ||
                    !matchingResolvedAnalysis)) ||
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
