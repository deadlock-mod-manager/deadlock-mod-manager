import { Button } from "@deadlock-mods/ui/components/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import { LayoutGrid, LayoutList } from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";
import { ViewMode } from "@/lib/view-mode";

type CatalogViewToggleProps = {
  value: ViewMode;
  onChange: (mode: ViewMode) => void;
};

export const CatalogViewToggle = ({
  value,
  onChange,
}: CatalogViewToggleProps) => {
  const { t } = useTranslation();

  return (
    <div className='flex h-9 items-center gap-0.5 rounded-lg border border-border/50 bg-secondary/40 p-0.5'>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            aria-label={t("mods.gridView")}
            aria-pressed={value === ViewMode.GRID}
            className='size-8'
            onClick={() => onChange(ViewMode.GRID)}
            size='icon'
            variant={value === ViewMode.GRID ? "secondary" : "ghost"}
            icon={<LayoutGrid className='h-4 w-4' />}
          />
        </TooltipTrigger>
        <TooltipContent>{t("mods.gridView")}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            aria-label={t("mods.listView")}
            aria-pressed={value === ViewMode.LIST}
            className='size-8'
            onClick={() => onChange(ViewMode.LIST)}
            size='icon'
            variant={value === ViewMode.LIST ? "secondary" : "ghost"}
            icon={<LayoutList className='h-4 w-4' />}
          />
        </TooltipTrigger>
        <TooltipContent>{t("mods.listView")}</TooltipContent>
      </Tooltip>
    </div>
  );
};
