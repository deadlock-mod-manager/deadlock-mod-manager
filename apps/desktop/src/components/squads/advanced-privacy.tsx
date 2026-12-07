import { useTranslation } from "react-i18next";
import { usePersistedStore } from "@/lib/store";
import { AdvancedDiscoverable } from "./advanced-discoverable";
import { AdvancedGroup } from "./advanced-group";
import { AdvancedSwitchRow } from "./advanced-switch-row";

export const AdvancedPrivacy = () => {
  const { t } = useTranslation();
  const showWhenInGame = usePersistedStore((state) => state.showWhenInGame);
  const setShowWhenInGame = usePersistedStore(
    (state) => state.setShowWhenInGame,
  );

  return (
    <AdvancedGroup
      id='squads-settings-privacy'
      title={t("squads.settings.groups.privacy")}>
      <AdvancedSwitchRow
        checked={showWhenInGame}
        description={t("squads.settings.showWhenPlaying.description")}
        id='toggle-show-when-in-game'
        onCheckedChange={setShowWhenInGame}
        title={t("squads.settings.showWhenPlaying.title")}
      />
      <AdvancedDiscoverable />
    </AdvancedGroup>
  );
};
