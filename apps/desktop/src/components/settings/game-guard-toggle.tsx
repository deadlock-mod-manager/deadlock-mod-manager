import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { SettingToggleRow } from "@/components/settings/setting-row";
import { applyGameGuardSetting } from "@/lib/game-guard";
import logger from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";

export const GameGuardToggle = () => {
  const { t } = useTranslation();
  const blockActionsWhileGameRunning = usePersistedStore(
    (state) => state.blockActionsWhileGameRunning,
  );
  const setBlockActionsWhileGameRunning = usePersistedStore(
    (state) => state.setBlockActionsWhileGameRunning,
  );

  // Saved only once the backend has it, so the switch never shows protection
  // the guard is not actually applying.
  const toggleMutation = useMutation({
    mutationFn: applyGameGuardSetting,
    onSuccess: (_, enabled) => {
      setBlockActionsWhileGameRunning(enabled);
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).error("Failed to sync the game guard setting");
    },
  });

  return (
    <SettingToggleRow
      checked={blockActionsWhileGameRunning}
      description={t("settings.gameGuardDescription")}
      disabled={toggleMutation.isPending}
      error={
        toggleMutation.isError ? t("settings.gameGuardSyncFailed") : undefined
      }
      id='toggle-setting-game-guard'
      onCheckedChange={(enabled) => toggleMutation.mutate(enabled)}
      title={t("settings.gameGuard")}
    />
  );
};
