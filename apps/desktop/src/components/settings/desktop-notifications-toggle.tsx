import { useTranslation } from "react-i18next";
import { SettingToggleRow } from "@/components/settings/setting-row";
import { usePersistedStore } from "@/lib/store";

export const DesktopNotificationsToggle = () => {
  const { t } = useTranslation();
  const enabled = usePersistedStore(
    (state) => state.desktopNotificationsEnabled,
  );
  const setEnabled = usePersistedStore(
    (state) => state.setDesktopNotificationsEnabled,
  );

  return (
    <SettingToggleRow
      checked={enabled}
      description={t("settings.desktopNotificationsDescription")}
      id='toggle-setting-desktop-notifications'
      onCheckedChange={setEnabled}
      title={t("settings.desktopNotifications")}
    />
  );
};
