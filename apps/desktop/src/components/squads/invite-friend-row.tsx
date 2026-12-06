import { Checkbox } from "@deadlock-mods/ui/components/checkbox";
import { CheckIcon, UsersThreeIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { SteamFriendAvatar } from "./steam-friend-avatar";

type InviteFriendRowProps = {
  steamId64: string;
  name?: string;
  avatarUrl?: string;
  usesSquads?: boolean;
  checked: boolean;
  disabled: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** Set for a friend who already has an invitation, which they can withdraw here. */
  invited?: { cancelling: boolean; onCancel: () => void };
};

export const InviteFriendRow = ({
  steamId64,
  name,
  avatarUrl,
  usesSquads,
  checked,
  disabled,
  onCheckedChange,
  invited,
}: InviteFriendRowProps) => {
  const { t } = useTranslation();
  const id = `invite-friend-${steamId64}`;
  const label = name ?? steamId64;

  return (
    <li
      className={cn(
        "flex items-center gap-3 rounded-[8px] p-2",
        checked ? "bg-primary/[0.06]" : "hover:bg-white/[0.03]",
      )}>
      <Checkbox
        aria-label={label}
        checked={checked}
        className='size-[18px] rounded-[5px] border-[#6B635C] border-[1.5px] shadow-none disabled:opacity-40 data-[state=checked]:border-primary [&_svg]:size-3'
        disabled={disabled || invited !== undefined}
        id={id}
        onCheckedChange={(value) => onCheckedChange(value === true)}
      />
      <label
        className={cn(
          "flex min-w-0 flex-1 items-center gap-3",
          invited === undefined && "cursor-pointer",
        )}
        htmlFor={id}>
        <SteamFriendAvatar
          avatarUrl={avatarUrl}
          className='size-7'
          fallbackClassName='bg-[#1E1A18] font-bold text-[11px] text-foreground leading-[1.21]'
          name={name}
        />
        <span className='min-w-0 truncate font-semibold text-[13px] leading-[1.21]'>
          {label}
        </span>
      </label>
      {usesSquads && invited === undefined && (
        <span className='flex shrink-0 items-center gap-[5px] rounded-[20px] bg-[#EFE0BE14] px-2 py-[3px] font-semibold text-[11px] text-primary leading-[1.21]'>
          <UsersThreeIcon className='size-[11px]' />
          {t("squads.inviteFriends.usesSquads")}
        </span>
      )}
      {invited && (
        <>
          <span className='flex shrink-0 items-center gap-[5px] rounded-[20px] bg-white/[0.06] px-2 py-[3px] font-semibold text-[11px] text-muted-foreground leading-[1.21]'>
            <CheckIcon className='size-[11px]' />
            {t("squads.inviteFriends.invited")}
          </span>
          <button
            className='shrink-0 font-semibold text-xs leading-[1.21] hover:underline disabled:opacity-50'
            disabled={invited.cancelling}
            onClick={invited.onCancel}
            type='button'>
            {t("squads.redesign.e.inviteFriends.cancelInvite")}
          </button>
        </>
      )}
    </li>
  );
};
