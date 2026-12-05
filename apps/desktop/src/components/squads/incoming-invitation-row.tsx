import type { IncomingFriendInvitation } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { useTranslation } from "react-i18next";
import { formatSquadDate } from "./format-squad-date";

type IncomingInvitationRowProps = {
  invitation: IncomingFriendInvitation;
  /** The inviter's name in the local Steam friends list; null when they are not in it. */
  friendName: string | null;
  disabled: boolean;
  onAccept: () => void;
  onDecline: () => void;
};

export const IncomingInvitationRow = ({
  invitation,
  friendName,
  disabled,
  onAccept,
  onDecline,
}: IncomingInvitationRowProps) => {
  const { t, i18n } = useTranslation();

  return (
    <li className='flex flex-wrap items-center justify-between gap-2 py-2'>
      <div className='min-w-0 space-y-0.5'>
        <p className='truncate font-medium text-sm'>{invitation.squadName}</p>
        {friendName === null ? (
          <p className='break-words text-xs text-yellow-500'>
            {t("squads.invitations.notFriend", {
              steamId: invitation.inviterSteamId,
            })}
          </p>
        ) : (
          <p className='text-sm'>
            {t("squads.invitations.from", { name: friendName })}
          </p>
        )}
        <p className='text-muted-foreground text-xs'>
          {t("squads.squad.members", { count: invitation.memberCount })}
          {" · "}
          {t("squads.invitations.expires", {
            date: formatSquadDate(invitation.expiresAt, i18n.language),
          })}
        </p>
      </div>
      <div className='ml-auto flex gap-2'>
        <Button disabled={disabled} onClick={onAccept} size='sm'>
          {t("squads.invitations.accept")}
        </Button>
        <Button
          disabled={disabled}
          onClick={onDecline}
          size='sm'
          variant='outline'>
          {t("squads.invitations.decline")}
        </Button>
      </div>
    </li>
  );
};
