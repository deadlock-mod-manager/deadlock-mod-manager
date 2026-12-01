import { useTranslation } from "react-i18next";
import { SettingToggleRow } from "@/components/settings/setting-row";
import { usePersistedStore } from "@/lib/store";
import { AdvancedGroup } from "./advanced-group";
import { AdvancedMainHeroes } from "./advanced-main-heroes";

type AdvancedSharingProps = {
  /** Null while signed out. */
  steamId: string | null;
};

export const AdvancedSharing = ({ steamId }: AdvancedSharingProps) => {
  const { t } = useTranslation();
  const showWhenInGame = usePersistedStore((state) => state.showWhenInGame);
  const setShowWhenInGame = usePersistedStore(
    (state) => state.setShowWhenInGame,
  );

  return (
    <AdvancedGroup
      description={t("squads.advanced.sharing.description")}
      id='squads-advanced-sharing'
      title={t("squads.advanced.sharing.title")}>
      <SettingToggleRow
        checked={showWhenInGame}
        description={t("settings.showWhenInGameDescription")}
        id='toggle-show-when-in-game'
        notes={
          <p className='text-muted-foreground text-sm'>
            {t("settings.showWhenInGameActivityHint")}
          </p>
        }
        onCheckedChange={setShowWhenInGame}
        title={t("settings.showWhenInGame")}
      />
      <AdvancedMainHeroes steamId={steamId} />
    </AdvancedGroup>
  );
};
