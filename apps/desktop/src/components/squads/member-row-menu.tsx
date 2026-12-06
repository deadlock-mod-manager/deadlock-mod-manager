import { Button } from "@deadlock-mods/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@deadlock-mods/ui/components/dropdown-menu";
import {
  CaretDownIcon,
  CaretUpIcon,
  DotsThreeIcon,
  UserMinusIcon,
} from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";

type MemberRowMenuProps = {
  memberName: string;
  expanded: boolean;
  onToggleExpanded: () => void;
  /** Absent when the user cannot remove this member. */
  removeLabel?: string;
  onRemove?: () => void;
};

export const MemberRowMenu = ({
  memberName,
  expanded,
  onToggleExpanded,
  removeLabel,
  onRemove,
}: MemberRowMenuProps) => {
  const { t } = useTranslation();
  const label = t("squads.redesign.b.row.menu", { name: memberName });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label={label}
          className='size-8 shrink-0 rounded-lg shadow-none'
          size='icon'
          title={label}
          variant='outline'>
          <DotsThreeIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end'>
        <DropdownMenuItem onSelect={onToggleExpanded}>
          {expanded ? <CaretUpIcon /> : <CaretDownIcon />}
          {t(
            expanded
              ? "squads.redesign.b.row.hideDetails"
              : "squads.redesign.b.row.showDetails",
          )}
        </DropdownMenuItem>
        {onRemove && removeLabel && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className='text-signal-poor focus:text-signal-poor'
              onSelect={onRemove}>
              <UserMinusIcon />
              {removeLabel}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
