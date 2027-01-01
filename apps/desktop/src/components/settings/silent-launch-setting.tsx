import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { CopyableCommand } from "@/components/shared/copyable-command";
import { SettingRow } from "@/components/settings/setting-row";
import { getSilentLaunchOption } from "@/lib/silent-launch";

export const SilentLaunchSetting = () => {
  const { t } = useTranslation();
  const { data: launchOption } = useQuery({
    queryKey: ["silent-launch-option"],
    queryFn: getSilentLaunchOption,
    staleTime: Infinity,
  });

  if (!launchOption) return null;

  return (
    <div className='space-y-3'>
      <SettingRow
        description={t("settings.silentLaunchDescription")}
        title={t("settings.silentLaunch")}>
        {null}
      </SettingRow>
      <CopyableCommand command={launchOption} />
      <p className='text-muted-foreground text-xs'>
        {t("settings.silentLaunchNote")}
      </p>
    </div>
  );
};
