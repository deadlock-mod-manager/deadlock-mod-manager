import { Button } from "@deadlock-mods/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@deadlock-mods/ui/components/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import { EyeOff, Files, MoreHorizontal, Trash2 } from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";

interface HeroModActionsMenuProps {
  hero: string;
  disabled: boolean;
  /** Takes it off this hero's list without touching the download. */
  onRemove: () => void;
  onDelete: () => void;
  /** Opens the mod's versions and files. */
  onManageFiles?: () => void;
}

export const HeroModActionsMenu = ({
  hero,
  disabled,
  onRemove,
  onDelete,
  onManageFiles,
}: HeroModActionsMenuProps) => {
  const { t } = useTranslation();

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              aria-label={t("skins.modActions")}
              className='size-7 text-muted-foreground'
              disabled={disabled}
              size='icon'
              variant='ghost'>
              <MoreHorizontal className='size-4' />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>{t("skins.modActions")}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align='end'>
        {onManageFiles && (
          <DropdownMenuItem onSelect={onManageFiles}>
            <Files className='h-4 w-4' />
            {t("modOptions.openTooltip")}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={onRemove}>
          <EyeOff className='h-4 w-4' />
          {t("skins.removeFromHero", { hero })}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className='text-destructive focus:bg-destructive/10 focus:text-destructive'
          onSelect={onDelete}>
          <Trash2 className='h-4 w-4' />
          {t("skins.deleteMod")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
