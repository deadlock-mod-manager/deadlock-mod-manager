import type { IncomingFriendInvitation } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  ArrowSquareOutIcon,
  CheckIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useTranslation } from "react-i18next";
import { useSteamPersona } from "@/lib/squads/steam-profile-lookup";
import { cn } from "@/lib/utils";
import { formatSquadDate } from "./format-squad-date";
import { squadButtonVariants } from "./squad-button-variants";
import { SteamFriendAvatar } from "./steam-friend-avatar";

type IncomingInvitationRowProps = {
  invitation: IncomingFriendInvitation;
  /** The inviter in the local Steam friends list; null when they are not in it. */
  friend: { name: string; avatarUrl?: string } | null;
  disabled: boolean;
  onAccept: () => void;
  onDecline: () => void;
};

export const IncomingInvitationRow = ({
  invitation,
  friend,
  disabled,
  onAccept,
  onDecline,
}: IncomingInvitationRowProps) => {
  const { t, i18n } = useTranslation();
  const persona = useSteamPersona(
    friend === null ? invitation.inviterSteamId : null,
  );
  const isFriend = friend !== null;
  const name = friend?.name ?? persona?.name;
  const meta = {
    count: invitation.memberCount,
    date: formatSquadDate(invitation.expiresAt, i18n.language),
  };

  return (
    <li
      className={cn(
        "flex flex-col gap-3 rounded-[12px] border bg-card p-[15px]",
        isFriend
          ? "border-[#6FA8F540]"
          : "border-[rgb(var(--squad-warning)/0.251)]",
      )}>
      <div className='flex items-center gap-3'>
        <SteamFriendAvatar
          avatarUrl={friend?.avatarUrl ?? persona?.avatarUrl}
          className='size-9'
          fallbackClassName='bg-[#1E1A18] font-bold text-foreground text-sm leading-[1.21]'
          name={name}
        />
        <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
          <p className='break-words font-semibold text-sm leading-[1.21]'>
            {t("squads.ownServer.invitation.title", {
              name: name ?? invitation.inviterSteamId,
              squad: invitation.squadName,
            })}
          </p>
          <p className='text-muted-foreground text-xs leading-[1.21]'>
            {t(
              isFriend
                ? "squads.ownServer.invitation.metaFriend"
                : "squads.ownServer.invitation.metaStranger",
              meta,
            )}
          </p>
          {!isFriend && (
            <button
              className='flex items-center gap-[5px] self-start font-semibold text-primary text-xs leading-[1.21] hover:underline'
              onClick={() =>
                void openUrl(
                  `https://steamcommunity.com/profiles/${invitation.inviterSteamId}`,
                )
              }
              type='button'>
              <ArrowSquareOutIcon className='size-3' />
              {t("squads.ownServer.invitation.viewProfile")}
            </button>
          )}
        </div>
      </div>
      {!isFriend && (
        <p className='flex items-start gap-2.5 rounded-[10px] bg-[rgb(var(--squad-warning)/0.063)] px-3 py-2.5 text-[#E8D3A8] text-xs leading-[1.45]'>
          <WarningIcon className='size-[15px] shrink-0 text-[rgb(var(--squad-warning))]' />
          {t("squads.ownServer.invitation.strangerWarning")}
        </p>
      )}
      <div className='flex justify-end gap-2'>
        <Button
          className={squadButtonVariants({
            size: "prompt",
            variant: "outline",
          })}
          disabled={disabled}
          onClick={onDecline}
          variant='outline'>
          {t("squads.invitations.decline")}
        </Button>
        <Button
          className={
            isFriend
              ? squadButtonVariants({ size: "prompt", variant: "primary" })
              : squadButtonVariants({ size: "prompt", variant: "outline" })
          }
          disabled={disabled}
          icon={<CheckIcon className='size-4' />}
          onClick={onAccept}
          variant={isFriend ? "default" : "outline"}>
          {t(
            isFriend
              ? "squads.invitations.accept"
              : "squads.ownServer.invitation.joinAnyway",
          )}
        </Button>
      </div>
    </li>
  );
};
