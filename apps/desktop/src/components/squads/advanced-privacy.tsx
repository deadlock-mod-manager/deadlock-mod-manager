import { useTranslation } from "react-i18next";
import { usePersistedStore } from "@/lib/store";
import { AdvancedDiscoverable } from "./advanced-discoverable";
import { AdvancedGroup } from "./advanced-group";
import { AdvancedSwitchRow } from "./advanced-switch-row";

type AdvancedPrivacyProps = {
  serverOrigin: string;
  signedIn: boolean;
};

export const AdvancedPrivacy = ({
  serverOrigin,
  signedIn,
}: AdvancedPrivacyProps) => {
  const { t } = useTranslation();
  const showWhenInGame = usePersistedStore((state) => state.showWhenInGame);
  const setShowWhenInGame = usePersistedStore(
    (state) => state.setShowWhenInGame,
  );

  return (
    <AdvancedGroup
      id='squads-settings-privacy'
      title={t("squads.redesign.c.groups.privacy")}>
      <AdvancedSwitchRow
        checked={showWhenInGame}
        description={t("squads.redesign.c.showWhenPlaying.description")}
        id='toggle-show-when-in-game'
        onCheckedChange={setShowWhenInGame}
        title={t("squads.redesign.c.showWhenPlaying.title")}
      />
      {signedIn && <AdvancedDiscoverable serverOrigin={serverOrigin} />}
    </AdvancedGroup>
  );
};
