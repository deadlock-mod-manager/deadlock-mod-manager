import { useTranslation } from "react-i18next";
import { useOwnProfile, useSetDiscoverable } from "@/lib/squads/use-squads";
import { AdvancedSwitchRow } from "./advanced-switch-row";
import { useSquadsSession } from "./squads-session-context";

/** Hidden until the server reports the setting, as an older server rejects a change to it alone. */
export const AdvancedDiscoverable = () => {
  const { t } = useTranslation();
  const { serverOrigin } = useSquadsSession();
  const profile = useOwnProfile(serverOrigin);
  const update = useSetDiscoverable(serverOrigin);
  if (!profile.data) return null;

  return (
    <AdvancedSwitchRow
      checked={
        (update.isPending ? update.variables : undefined) ??
        profile.data.discoverable
      }
      description={t("squads.settings.discoverable.description")}
      disabled={update.isPending}
      id='toggle-squads-discoverable'
      onCheckedChange={(checked) => update.mutate(checked)}
      snugDescription
      title={t("squads.settings.discoverable.title")}
    />
  );
};
