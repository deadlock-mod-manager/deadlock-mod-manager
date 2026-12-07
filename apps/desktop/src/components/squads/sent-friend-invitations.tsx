import type { FriendInvitation } from "@deadlock-mods/shared";
import { useRevokeFriendInvitation } from "@/lib/squads/use-squads";
import type { SteamFriendDto } from "@/types/generated/SteamFriendDto";
import { InviteFriendRow } from "./invite-friend-row";
import { useSquadsSession } from "./squads-session-context";

type SentFriendInvitationsProps = {
  squadId: string;
  invitations: FriendInvitation[];
  friends: ReadonlyMap<string, SteamFriendDto>;
  /** Lowercased search text; empty shows every invitation. */
  search: string;
};

/** Rows for the friend list of the invite dialog, one per invitation still out. */
export const SentFriendInvitations = ({
  squadId,
  invitations,
  friends,
  search,
}: SentFriendInvitationsProps) => {
  const { serverOrigin } = useSquadsSession();
  const revoke = useRevokeFriendInvitation(serverOrigin, squadId);

  return invitations
    .map((invitation) => ({
      steamId: invitation.steamId,
      friend: friends.get(invitation.steamId),
    }))
    .filter(({ steamId, friend }) =>
      (friend?.name ?? steamId).toLowerCase().includes(search),
    )
    .map(({ steamId, friend }) => (
      <InviteFriendRow
        avatarUrl={friend?.avatarUrl}
        checked={false}
        disabled
        invited={{
          cancelling: revoke.isPending && revoke.variables === steamId,
          onCancel: () => revoke.mutate(steamId),
        }}
        key={steamId}
        name={friend?.name}
        onCheckedChange={() => undefined}
        steamId64={steamId}
      />
    ));
};
