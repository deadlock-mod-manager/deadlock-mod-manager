import {
  ToggleGroup,
  ToggleGroupItem,
} from "@deadlock-mods/ui/components/toggle-group";
import { useTranslation } from "react-i18next";
import {
  isReceptionMode,
  type ReceptionMode,
} from "@/lib/store/slices/sync-server";

const OPTIONS: readonly ReceptionMode[] = ["auto", "ask", "ignore"];

type SquadsSetupCardReceptionProps = {
  value: ReceptionMode;
  onChange: (mode: ReceptionMode) => void;
  labelledBy: string;
  describedBy: string;
};

export const SquadsSetupCardReception = ({
  value,
  onChange,
  labelledBy,
  describedBy,
}: SquadsSetupCardReceptionProps) => {
  const { t } = useTranslation();

  return (
    <ToggleGroup
      aria-describedby={describedBy}
      aria-labelledby={labelledBy}
      className='shrink-0 gap-0.5 rounded-lg bg-foreground/[0.06] p-[3px]'
      onValueChange={(next) => {
        if (isReceptionMode(next)) onChange(next);
      }}
      type='single'
      value={value}>
      {OPTIONS.map((mode) => (
        <ToggleGroupItem
          className='h-auto rounded-md px-3 py-[5px] font-medium text-foreground/80 text-xs leading-[15px] data-[state=on]:bg-primary data-[state=on]:font-bold data-[state=on]:text-primary-foreground'
          key={mode}
          value={mode}>
          {t(`squads.redesign.a.setup.reception.${mode}`)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
};
