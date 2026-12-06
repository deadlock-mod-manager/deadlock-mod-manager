import { Button } from "@deadlock-mods/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@deadlock-mods/ui/components/dropdown-menu";
import {
  DotsThreeIcon,
  PencilSimpleIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";

type SquadPickMenuProps = {
  modName: string;
  removing: boolean;
  onEditNote?: () => void;
  onRemove: () => void;
};

/** The actions open to the owner and to whoever suggested the pick. */
export const SquadPickMenu = ({
  modName,
  removing,
  onEditNote,
  onRemove,
}: SquadPickMenuProps) => {
  const { t } = useTranslation();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label={t("squads.redesign.e.picks.menu", { name: modName })}
          className='size-8 rounded-[8px]'
          size='icon'
          variant='outline'>
          <DotsThreeIcon className='size-4' weight='bold' />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end'>
        {onEditNote && (
          <DropdownMenuItem className='gap-3' onSelect={onEditNote}>
            <PencilSimpleIcon className='size-4' />
            {t("squads.picks.editNote")}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          className='gap-3 text-red-400 focus:text-red-400'
          disabled={removing}
          onSelect={onRemove}>
          <TrashIcon className='size-4' />
          {t("squads.redesign.e.picks.removeForEveryone")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
