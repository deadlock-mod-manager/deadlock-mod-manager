import {
  ToggleGroup,
  ToggleGroupItem,
} from "@deadlock-mods/ui/components/toggle-group";
import { useTranslation } from "react-i18next";
import { usePersistedStore } from "@/lib/store";
import { isReceptionMode } from "@/lib/store/slices/sync-server";
import { AdvancedRow } from "./advanced-row";

const SEGMENT_ORDER = ["auto", "ask", "ignore"] as const;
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
        <ToggleGroup
          aria-describedby={DESCRIPTION_ID}
          aria-label={t("squads.redesign.c.receptionDefault.title")}
          className='gap-0.5 rounded-[8px] bg-[#1E1A18] p-[3px]'
          id='select-squads-reception-default'
          onValueChange={(value) => {
            if (isReceptionMode(value)) setReceptionDefault(value);
          }}
          type='single'
          value={receptionDefault ?? ""}>
          {SEGMENT_ORDER.map((mode) => (
            <ToggleGroupItem
              className='h-auto min-w-0 rounded-[6px] px-2.5 py-1 font-medium text-[#CFC8BC] text-xs leading-[1.2] data-[state=on]:bg-primary data-[state=on]:font-bold data-[state=on]:text-primary-foreground'
              key={mode}
              title={t(`squads.member.receptionModes.${mode}`)}
              value={mode}>
              {t(`squads.redesign.c.receptionDefault.modes.${mode}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      }
      description={t("squads.redesign.c.receptionDefault.description")}
      descriptionId={DESCRIPTION_ID}
      title={t("squads.redesign.c.receptionDefault.title")}
    />
  );
};
