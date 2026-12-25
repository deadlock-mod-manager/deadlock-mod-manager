import { useApplyPerfConfig } from "@/hooks/performance/use-perf-mutations";
import { applySourceFor } from "@/lib/performance/config-list";
import { turnedOffRequest } from "@/lib/performance/history";
import { usePersistedStore } from "@/lib/store";
import { Button } from "@deadlock-mods/ui/components/button";
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";

/** Applies the config that was just turned off again. */
export const UndoButton = () => {
  const { t } = useTranslation();
  const history = usePersistedStore((state) => state.perfHistory);
  const userConfigs = usePersistedStore((state) => state.perfUserConfigs);
  const applyMutation = useApplyPerfConfig();
  const request = turnedOffRequest(history, userConfigs);
  if (!request) return null;

  return (
    <Button
      icon={<ArrowCounterClockwiseIcon aria-hidden />}
      isLoading={applyMutation.isPending}
      onClick={() =>
        applyMutation.mutate({
          request,
          source: applySourceFor(request.configId, userConfigs),
          entryPoint: "undo",
        })
      }
      size='sm'
      variant='ghost'>
      {t("performance.activeStatus.undo")}
    </Button>
  );
};
