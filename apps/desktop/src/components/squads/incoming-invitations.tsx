import type { Squad } from "@deadlock-mods/shared";
import { useTranslation } from "react-i18next";
import { useSteamFriends } from "@/hooks/use-steam-friends";
import {
  useAcceptFriendInvitation,
  useDeclineFriendInvitation,
  useIncomingInvitations,
} from "@/lib/squads/use-squads";
import { IncomingInvitationRow } from "./incoming-invitation-row";

type IncomingInvitationsProps = {
  serverOrigin: string;
  steamId: string;
  onAccepted: (squad: Squad) => void;
};

/** Holds the mutations itself, so an accepted row leaving the list still calls `onAccepted`. */
export const IncomingInvitations = ({
  serverOrigin,
  steamId,
  onAccepted,
}: IncomingInvitationsProps) => {
  const { t } = useTranslation();
  const invitations = useIncomingInvitations(serverOrigin);
  const friends = useSteamFriends(steamId);
  const accept = useAcceptFriendInvitation(serverOrigin);
  const decline = useDeclineFriendInvitation(serverOrigin);

  if (!invitations.data?.length || friends.isPending) return null;

  const friendNames = new Map(
    (friends.data ?? []).map((friend) => [friend.steamId64, friend.name]),
  );
  const busy = accept.isPending || decline.isPending;

  return (
    <section className='flex flex-col gap-1 rounded-lg border border-primary/40 p-4'>
      <h3 className='font-bold text-sm'>{t("squads.invitations.title")}</h3>
      <ul className='divide-y'>
        {invitations.data.map((invitation) => {
          const friendName = friendNames.get(invitation.inviterSteamId) ?? null;
          return (
            <IncomingInvitationRow
              disabled={busy}
              friendName={friendName}
              invitation={invitation}
              key={invitation.squadId}
              onAccept={() =>
                accept.mutate(
                  {
                    squadId: invitation.squadId,
                    inviterIsFriend: friendName !== null,
                  },
                  { onSuccess: onAccepted },
                )
              }
              onDecline={() => decline.mutate(invitation.squadId)}
            />
          );
        })}
      </ul>
    </section>
  );
};
