import { useTranslation } from "react-i18next";
import { SettingToggleRow } from "@/components/settings/setting-row";
import { usePersistedStore } from "@/lib/store";

export const HeroSkinsSettings = () => {
  const { t } = useTranslation();
  const heroExtrasEnabled = usePersistedStore(
    (state) => state.heroExtrasEnabled,
  );
  const setHeroExtrasEnabled = usePersistedStore(
    (state) => state.setHeroExtrasEnabled,
  );

  return (
    <SettingToggleRow
      checked={heroExtrasEnabled}
      description={t("settings.heroExtrasDescription")}
      id='toggle-setting-hero-extras'
      onCheckedChange={setHeroExtrasEnabled}
      title={t("settings.heroExtras")}
    />
  );
};
