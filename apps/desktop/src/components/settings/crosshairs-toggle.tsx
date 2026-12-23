import { useMutation, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { SettingToggleRow } from "@/components/settings/setting-row";
import { InlineMessage } from "@/components/shared/inline-message";
import { useGameRunning } from "@/hooks/use-mod-health";
import { getErrorMessage } from "@/lib/errors";
import { isGameRunningError } from "@/lib/game-guard";
import logger from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";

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
  const gameRunning = useGameRunning();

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
      queryClient.invalidateQueries({ queryKey: ["autoexec-config"] });
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => logger.errorOnly(error),
  });

  const handleToggle = (checked: boolean) => {
    toggleMutation.mutate(checked);
  };

  const message = () => {
    const { error, isSuccess } = toggleMutation;
    if (gameRunning || isGameRunningError(error)) {
      return (
        <InlineMessage
          title={t("crosshairs.stopGameBeforeChange")}
          tone={gameRunning ? "note" : "error"}
        />
      );
    }
    if (error) {
      return (
        <InlineMessage
          description={getErrorMessage(error)}
          title={t("crosshairs.toggleError")}
        />
      );
    }
    if (!isSuccess || (crosshairsEnabled && !activeCrosshair)) return null;
    return (
      <InlineMessage
        title={t(
          crosshairsEnabled
            ? "crosshairs.appliedRestart"
            : "crosshairs.removedRestart",
        )}
        tone='note'
      />
    );
  };

  return (
    <SettingToggleRow
      checked={crosshairsEnabled}
      description={t(
        compact
          ? "crosshairs.toggleHint"
          : "settings.customCrosshairsDescription",
      )}
      disabled={toggleMutation.isPending || gameRunning}
      id='toggle-setting-crosshairs'
      notes={message()}
      onCheckedChange={handleToggle}
      title={t("settings.customCrosshairs")}
    />
  );
};
