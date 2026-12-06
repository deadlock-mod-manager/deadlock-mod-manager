import { useTranslation } from "react-i18next";
import { usePersistedStore } from "@/lib/store";
import { AdvancedExceptions } from "./advanced-exceptions";
import { AdvancedGroup } from "./advanced-group";
import { AdvancedReception } from "./advanced-reception";
import { AdvancedSwitchRow } from "./advanced-switch-row";

export const AdvancedReceiving = ({
  serverOrigin,
}: {
  serverOrigin: string;
}) => {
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
      title={t("squads.redesign.c.groups.accept")}>
      <AdvancedReception />
      <AdvancedExceptions serverOrigin={serverOrigin} />
      <AdvancedSwitchRow
        checked={onlyWhenOnline}
        description={t("squads.redesign.c.onlyWhenOnline.description")}
        id='toggle-squads-only-when-online'
        onCheckedChange={setOnlyWhenOnline}
        title={t("squads.redesign.c.onlyWhenOnline.title")}
      />
      <AdvancedSwitchRow
        checked={allowNsfw}
        description={t("squads.redesign.c.allowNsfw.description")}
        id='toggle-allow-nsfw-from-squads'
        onCheckedChange={setAllowNsfw}
        snugDescription
        title={t("squads.redesign.c.allowNsfw.title")}
      />
    </AdvancedGroup>
  );
};
