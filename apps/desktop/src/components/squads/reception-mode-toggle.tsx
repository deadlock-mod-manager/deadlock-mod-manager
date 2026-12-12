import {
  ToggleGroup,
  ToggleGroupItem,
} from "@deadlock-mods/ui/components/toggle-group";
import { useTranslation } from "react-i18next";
import {
  isReceptionMode,
  RECEPTION_MODE_DISPLAY_ORDER,
  type ReceptionMode,
} from "@/lib/store/slices/squads";

const LOOK = {
  row: {
    group: "shrink-0 gap-0.5 rounded-lg bg-secondary/60 p-[3px]",
    item: "h-auto min-w-0 rounded-md px-2.5 py-1 font-medium text-foreground/80 text-xs leading-[15px] hover:bg-foreground/5 hover:text-foreground",
  },
  setup: {
    group: "shrink-0 gap-0.5 rounded-lg bg-foreground/[0.06] p-[3px]",
    item: "h-auto rounded-md px-3 py-[5px] font-medium text-foreground/80 text-xs leading-[15px]",
  },
  settings: {
    group: "gap-0.5 rounded-[8px] bg-[#1E1A18] p-[3px]",
    item: "h-auto min-w-0 rounded-[6px] px-2.5 py-1 font-medium text-[#CFC8BC] text-xs leading-[1.2]",
  },
} as const;

const SELECTED =
  "data-[state=on]:bg-primary data-[state=on]:font-bold data-[state=on]:text-primary-foreground";

type ReceptionModeToggleProps = {
  /** Null when no mode is chosen yet. */
  value: ReceptionMode | null;
  onChange: (mode: ReceptionMode) => void;
  look: keyof typeof LOOK;
  /** Explains each mode on hover. */
  withTitles?: boolean;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
};

/** Auto, Ask or Ignore: how friends' skins reach the user. */
export const ReceptionModeToggle = ({
  value,
  onChange,
  look,
  withTitles = false,
  ...aria
}: ReceptionModeToggleProps) => {
  const { t } = useTranslation();

  return (
    <ToggleGroup
      {...aria}
      className={LOOK[look].group}
      onValueChange={(next) => {
        if (isReceptionMode(next)) onChange(next);
      }}
      type='single'
      value={value ?? ""}>
      {RECEPTION_MODE_DISPLAY_ORDER.map((mode) => (
        <ToggleGroupItem
          className={`${LOOK[look].item} ${SELECTED}`}
          key={mode}
          title={
            withTitles ? t(`squads.member.receptionModes.${mode}`) : undefined
          }
          value={mode}>
          {t(`squads.reception.modes.${mode}`)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
};
