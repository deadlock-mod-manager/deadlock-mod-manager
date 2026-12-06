import type { Squad } from "@deadlock-mods/shared";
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
  const invitations = useIncomingInvitations(serverOrigin);
  const friends = useSteamFriends(steamId);
  const accept = useAcceptFriendInvitation(serverOrigin);
  const decline = useDeclineFriendInvitation(serverOrigin);

  if (!invitations.data?.length || friends.isPending) return null;

  const friendsById = new Map(
    (friends.data ?? []).map((friend) => [friend.steamId64, friend]),
  );
  const busy = accept.isPending || decline.isPending;

  return (
    <ul className='flex flex-col gap-2.5'>
      {invitations.data.map((invitation) => {
        const friend = friendsById.get(invitation.inviterSteamId);
        return (
          <IncomingInvitationRow
            disabled={busy}
            invitation={invitation}
            friend={friend ?? null}
            key={invitation.squadId}
            onAccept={() =>
              accept.mutate(
                {
                  squadId: invitation.squadId,
                  inviterIsFriend: friend !== undefined,
                },
                { onSuccess: onAccepted },
              )
            }
            onDecline={() => decline.mutate(invitation.squadId)}
          />
        );
      })}
    </ul>
  );
};
