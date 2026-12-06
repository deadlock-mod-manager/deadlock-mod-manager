import { Button } from "@deadlock-mods/ui/components/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import { LayoutGrid, LayoutList } from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";
import { ViewMode } from "@/lib/store/slices/ui";

const VIEW_MODE_OPTIONS = [
  { mode: ViewMode.GRID, labelKey: "mods.gridView", Icon: LayoutGrid },
  { mode: ViewMode.LIST, labelKey: "mods.listView", Icon: LayoutList },
] as const;

type ViewModeToggleProps = {
  value: ViewMode;
  onChange: (mode: ViewMode) => void;
};

export const ViewModeToggle = ({ value, onChange }: ViewModeToggleProps) => {
  const { t } = useTranslation();

  return VIEW_MODE_OPTIONS.map(({ mode, labelKey, Icon }) => (
    <Tooltip key={mode}>
      <TooltipTrigger asChild>
        <Button
          aria-label={t(labelKey)}
          aria-pressed={value === mode}
          className='size-8'
          onClick={() => onChange(mode)}
          size='icon'
          variant={value === mode ? "secondary" : "ghost"}
          icon={<Icon className='h-4 w-4' />}
        />
      </TooltipTrigger>
      <TooltipContent>{t(labelKey)}</TooltipContent>
    </Tooltip>
  ));
};
