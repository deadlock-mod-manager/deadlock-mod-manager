import { useTranslation } from "react-i18next";
import { useOwnProfile, useSetDiscoverable } from "@/lib/squads/use-squads";
import { AdvancedSwitchRow } from "./advanced-switch-row";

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
    <AdvancedSwitchRow
      checked={
        (update.isPending ? update.variables : undefined) ??
        profile.data.discoverable
      }
      description={t("squads.redesign.c.discoverable.description")}
      disabled={update.isPending}
      id='toggle-squads-discoverable'
      onCheckedChange={(checked) => update.mutate(checked)}
      snugDescription
      title={t("squads.redesign.c.discoverable.title")}
    />
  );
};
