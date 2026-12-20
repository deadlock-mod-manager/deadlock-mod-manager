import { useTranslation } from "react-i18next";
import { usePersistedStore } from "@/lib/store";
import { AdvancedExceptions } from "./advanced-exceptions";
import { AdvancedGroup } from "./advanced-group";
import { AdvancedReception } from "./advanced-reception";
import { AdvancedSwitchRow } from "./advanced-switch-row";

export const AdvancedReceiving = () => {
  const { t } = useTranslation();
  const onlyWhenOnline = usePersistedStore((state) => state.onlyWhenOnline);
  const setOnlyWhenOnline = usePersistedStore(
    (state) => state.setOnlyWhenOnline,
  );
  const allowNsfw = usePersistedStore((state) => state.allowNsfwFromSquads);
  const setAllowNsfw = usePersistedStore(
    (state) => state.setAllowNsfwFromSquads,
  );

  return (
    <AdvancedGroup
      id='squads-settings-accept'
      title={t("squads.settings.groups.accept")}>
      <AdvancedReception />
      <AdvancedExceptions />
      <AdvancedSwitchRow
        checked={onlyWhenOnline}
        description={t("squads.settings.onlyWhenOnline.description")}
        id='toggle-squads-only-when-online'
        onCheckedChange={setOnlyWhenOnline}
        title={t("squads.settings.onlyWhenOnline.title")}
      />
      <AdvancedSwitchRow
        checked={allowNsfw}
        description={t("squads.settings.allowNsfw.description")}
        id='toggle-allow-nsfw-from-squads'
        onCheckedChange={setAllowNsfw}
        snugDescription
        title={t("squads.settings.allowNsfw.title")}
      />
    </AdvancedGroup>
  );
};
