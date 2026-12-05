import { useTranslation } from "react-i18next";
import { SettingToggleRow } from "@/components/settings/setting-row";
import { useOwnProfile, useSetDiscoverable } from "@/lib/squads/use-squads";

/** Hidden until the server reports the setting, as an older server rejects a change to it alone. */
export const AdvancedDiscoverable = ({
  serverOrigin,
}: {
  serverOrigin: string;
}) => {
  const { t } = useTranslation();
  const profile = useOwnProfile(serverOrigin);
  const update = useSetDiscoverable(serverOrigin);
  if (!profile.data) return null;

  return (
    <SettingToggleRow
      checked={
        (update.isPending ? update.variables : undefined) ??
        profile.data.discoverable
      }
      description={t("squads.advanced.discoverableDescription")}
      disabled={update.isPending}
      id='toggle-squads-discoverable'
      onCheckedChange={(checked) => update.mutate(checked)}
      title={t("squads.advanced.discoverable")}
    />
  );
};
