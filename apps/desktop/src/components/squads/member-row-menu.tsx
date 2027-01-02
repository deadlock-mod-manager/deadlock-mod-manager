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
  PackageIcon,
  UserMinusIcon,
} from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

type MemberRowMenuProps = {
  memberName: string;
  expanded: boolean;
  onToggleExpanded: () => void;
  /** Where the member's mods are listed; absent when they don't share them. */
  modsPath?: string;
  /** Absent when the user cannot remove this member. */
  removeLabel?: string;
  onRemove?: () => void;
};

export const MemberRowMenu = ({
  memberName,
  expanded,
  onToggleExpanded,
  modsPath,
  removeLabel,
  onRemove,
}: MemberRowMenuProps) => {
  const { t } = useTranslation();
  const label = t("squads.home.row.menu", { name: memberName });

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
              ? "squads.home.row.hideDetails"
              : "squads.home.row.showDetails",
          )}
        </DropdownMenuItem>
        {modsPath && (
          <DropdownMenuItem asChild>
            <Link to={modsPath}>
              <PackageIcon />
              {t("friends.mods.title", { name: memberName })}
            </Link>
          </DropdownMenuItem>
        )}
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
