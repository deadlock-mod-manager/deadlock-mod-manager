import { toast } from "@deadlock-mods/ui/components/sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { SettingToggleRow } from "@/components/settings/setting-row";
import { getErrorMessage } from "@/lib/errors";
import logger from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import { isTauriError } from "@/types/tauri";

export const CrosshairsToggle = ({
  compact = false,
}: {
  compact?: boolean;
}) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const crosshairsEnabled = usePersistedStore(
    (state) => state.crosshairsEnabled,
  );
  const setCrosshairsEnabled = usePersistedStore(
    (state) => state.setCrosshairsEnabled,
  );
  const activeCrosshair = usePersistedStore((state) => state.activeCrosshair);

  const toggleMutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      if (!enabled) {
        return invoke("disable_custom_crosshairs");
      }
      if (activeCrosshair) {
        return invoke("apply_crosshair_to_autoexec", {
          config: activeCrosshair,
        });
      }
    },
    onSuccess: (_, enabled) => {
      setCrosshairsEnabled(enabled);
      if (!enabled) {
        toast.success(t("crosshairs.removedRestart"));
      } else if (activeCrosshair) {
        toast.success(t("crosshairs.appliedRestart"));
      }
      queryClient.invalidateQueries({ queryKey: ["autoexec-config"] });
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.errorOnly(error);
      if (isTauriError(error) && error.kind === "gameRunning") {
        toast.error(t("crosshairs.stopGameBeforeChange"));
        return;
      }
      toast.error(t("crosshairs.toggleError"), {
        description: getErrorMessage(error),
      });
    },
  });

  const handleToggle = (checked: boolean) => {
    toggleMutation.mutate(checked);
  };

  return (
    <SettingToggleRow
      checked={crosshairsEnabled}
      description={t(
        compact
          ? "crosshairs.toggleHint"
          : "settings.customCrosshairsDescription",
      )}
      disabled={toggleMutation.isPending}
      id='toggle-setting-crosshairs'
      onCheckedChange={handleToggle}
      title={t("settings.customCrosshairs")}
    />
  );
};
