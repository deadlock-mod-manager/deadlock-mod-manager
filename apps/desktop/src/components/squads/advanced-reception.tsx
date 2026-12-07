import { useTranslation } from "react-i18next";
import { usePersistedStore } from "@/lib/store";
import { AdvancedRow } from "./advanced-row";
import { ReceptionModeToggle } from "./reception-mode-toggle";

const DESCRIPTION_ID = "select-squads-reception-default-description";

export const AdvancedReception = () => {
  const { t } = useTranslation();
  const receptionDefault = usePersistedStore((state) => state.receptionDefault);
  const setReceptionDefault = usePersistedStore(
    (state) => state.setReceptionDefault,
  );

  return (
    <AdvancedRow
      control={
        <ReceptionModeToggle
          aria-describedby={DESCRIPTION_ID}
          aria-label={t("squads.settings.receptionDefault.title")}
          id='select-squads-reception-default'
          look='settings'
          onChange={setReceptionDefault}
          value={receptionDefault}
          withTitles
        />
      }
      description={t("squads.settings.receptionDefault.description")}
      descriptionId={DESCRIPTION_ID}
      title={t("squads.settings.receptionDefault.title")}
    />
  );
};
