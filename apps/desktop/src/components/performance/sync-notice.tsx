import { toast } from "@deadlock-mods/ui/components/sonner";
import { useShownRef } from "@/hooks/use-shown-ref";
import { InlineMessage } from "@/components/shared/inline-message";
import { analytics } from "@/lib/analytics";
import { failureOutcome } from "@/lib/analytics/client";
import { getErrorMessage } from "@/lib/errors";
import { isGameRunningError } from "@/lib/game-guard";
import logger from "@/lib/logger";
import { reapplyPerfConfig } from "@/lib/performance/api";
import { applySourceFor } from "@/lib/performance/config-list";
import { perfQueryKeys } from "@/lib/performance/query-keys";
import { presetIdFromConfigId } from "@/lib/performance/request";
import { usePersistedStore } from "@/lib/store";
import type { DesiredOverlay } from "@/types/generated/DesiredOverlay";
import type { PerfStatus } from "@/types/generated/PerfStatus";
import { isTauriError } from "@/types/tauri";
import { AlertAction } from "@deadlock-mods/ui/components/alert";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Notice } from "./notice";

const useReapplyPerfConfig = ({ request }: DesiredOverlay) => {
  const { t } = useTranslation();
  const shownRef = useShownRef();
  const queryClient = useQueryClient();
  const userConfigs = usePersistedStore((state) => state.perfUserConfigs);

  return useMutation<PerfStatus, Error>({
    mutationFn: async () => {
      const attempt = analytics.start("performance_config_apply", {
        source: applySourceFor(request.configId, userConfigs),
        preset_id: presetIdFromConfigId(request.configId) ?? undefined,
        entry_point: "reapply",
        include_engine_sections: request.includeEngineSections,
      });
      try {
        const status = await reapplyPerfConfig();
        attempt.finish("completed", {
          applied_count: status.desired?.counts.applies,
        });
        return status;
      } catch (error) {
        attempt.finish(
          failureOutcome(isTauriError(error) ? error.kind : undefined),
        );
        throw error;
      }
    },
    meta: { skipGlobalErrorHandler: true },
    onSuccess: (status) => {
      queryClient.setQueryData(perfQueryKeys.status(), status);
      queryClient.invalidateQueries({ queryKey: perfQueryKeys.all });
    },
    onError: (error) => {
      if (isGameRunningError(error)) return;
      logger.withError(error).error("Re-applying performance config failed");
      if (!shownRef.current) {
        toast.error(t("performance.activeStatus.reapplyFailed"), {
          description: getErrorMessage(error),
        });
      }
    },
  });
};

export const SyncNotice = ({
  status,
  desired,
}: {
  status: PerfStatus;
  desired: DesiredOverlay;
}) => {
  const { t } = useTranslation();
  const reapplyMutation = useReapplyPerfConfig(desired);
  const handEdited = status.applied?.handEdited ?? [];
  if (status.inSync && handEdited.length === 0) return null;

  const message = () => {
    if (handEdited.length > 0) {
      return t("performance.activeStatus.handEdited", {
        count: handEdited.length,
        keys: handEdited
          .slice(0, 3)
          .map((path) => path[path.length - 1])
          .join(", "),
      });
    }
    return status.applied === null
      ? t("performance.activeStatus.notInFile")
      : t("performance.activeStatus.outOfDate");
  };

  return (
    <div className='flex flex-col gap-1.5'>
      <Notice
        action={
          <AlertAction
            icon={ArrowsClockwiseIcon}
            isLoading={reapplyMutation.isPending}
            onClick={() => reapplyMutation.mutate()}>
            {t("performance.activeStatus.reapply")}
          </AlertAction>
        }>
        {message()}
      </Notice>
      {reapplyMutation.isError &&
        !isGameRunningError(reapplyMutation.error) && (
          <InlineMessage
            className='px-1'
            description={getErrorMessage(reapplyMutation.error)}
            title={t("performance.activeStatus.reapplyFailed")}
          />
        )}
    </div>
  );
};
