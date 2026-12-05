import type { FriendInvitation } from "@deadlock-mods/shared";
import { Badge } from "@deadlock-mods/ui/components/badge";
import { Button } from "@deadlock-mods/ui/components/button";
import { useTranslation } from "react-i18next";
import { useRevokeFriendInvitation } from "@/lib/squads/use-squads";

type SentFriendInvitationsProps = {
  serverOrigin: string;
  squadId: string;
  invitations: FriendInvitation[];
  friendNames: ReadonlyMap<string, string>;
};

export const SentFriendInvitations = ({
  serverOrigin,
  squadId,
  invitations,
  friendNames,
}: SentFriendInvitationsProps) => {
  const { t } = useTranslation();
  const revoke = useRevokeFriendInvitation(serverOrigin, squadId);

  if (invitations.length === 0) return null;

  return (
    <ul className='max-h-28 shrink-0 divide-y overflow-y-auto rounded-md border'>
      {invitations.map((invitation) => (
        <li
          className='flex items-center justify-between gap-2 px-3 py-2'
          key={invitation.steamId}>
          <span className='min-w-0 truncate text-sm'>
            {friendNames.get(invitation.steamId) ?? invitation.steamId}
          </span>
          <div className='flex shrink-0 items-center gap-2'>
            <Badge variant='outline'>{t("squads.inviteFriends.invited")}</Badge>
            <Button
              disabled={revoke.isPending}
              onClick={() => revoke.mutate(invitation.steamId)}
              size='sm'
              variant='ghost'>
              {t("squads.inviteFriends.cancel")}
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
};
