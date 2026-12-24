import { useMutation } from "@tanstack/react-query";
import { platform } from "@tauri-apps/plugin-os";
import { useTranslation } from "react-i18next";
import { SettingToggleRow } from "@/components/settings/setting-row";
import logger from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import { applyTrayBehavior, type TrayBehavior } from "@/lib/tray";

export const TrayToggles = () => {
  const { t } = useTranslation();
  const minimizeToTray = usePersistedStore((state) => state.minimizeToTray);
  const closeToTray = usePersistedStore((state) => state.closeToTray);
  const setTrayBehavior = usePersistedStore((state) => state.setTrayBehavior);

  const toggleMutation = useMutation({
    mutationFn: applyTrayBehavior,
    meta: { skipGlobalErrorHandler: true },
    onSuccess: (_, behavior) => {
      setTrayBehavior(behavior);
    },
    onError: (error) => {
      logger.withError(error).error("Failed to sync the tray settings");
    },
  });

  const update = (change: Partial<TrayBehavior>) =>
    toggleMutation.mutate({ minimizeToTray, closeToTray, ...change });

  // The switches are off limits while a change is saved, so whatever the failed
  // request and the store disagree on is the switch that was changed.
  const errorFor = (setting: keyof TrayBehavior, saved: boolean) =>
    toggleMutation.isError && toggleMutation.variables[setting] !== saved
      ? t("settings.traySyncFailed")
      : undefined;

  // The Linux build has no tray, see tray_linux.rs
  if (platform() === "linux") return null;

  return (
    <>
      <SettingToggleRow
        checked={minimizeToTray}
        description={t("settings.minimizeToTrayDescription")}
        disabled={toggleMutation.isPending}
        error={errorFor("minimizeToTray", minimizeToTray)}
        id='toggle-setting-minimize-to-tray'
        onCheckedChange={(enabled) => update({ minimizeToTray: enabled })}
        title={t("settings.minimizeToTray")}
      />
      <SettingToggleRow
        checked={closeToTray}
        description={t("settings.closeToTrayDescription")}
        disabled={toggleMutation.isPending}
        error={errorFor("closeToTray", closeToTray)}
        id='toggle-setting-close-to-tray'
        onCheckedChange={(enabled) => update({ closeToTray: enabled })}
        title={t("settings.closeToTray")}
      />
    </>
  );
};
