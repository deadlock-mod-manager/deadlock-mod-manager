import { useSteamFriends } from "@/hooks/use-steam-friends";
import { useSteamPersona } from "@/lib/squads/steam-profile-lookup";
import { MemberRowAvatar } from "./member-row-avatar";
import { useSquadsSession } from "./squads-session-context";

type MemberRowFriendAvatarProps = {
  name: string;
  steamId: string;
};

/** A friend's Steam avatar from the local friends list, else Steam's current one through the DMM API. */
export const MemberRowFriendAvatar = ({
  name,
  steamId,
}: MemberRowFriendAvatarProps) => {
  const { steamId: ownSteamId } = useSquadsSession();
  const friends = useSteamFriends(ownSteamId);
  const listed = friends.data?.find((friend) => friend.steamId64 === steamId);
  const persona = useSteamPersona(listed?.avatarUrl ? null : steamId);

  return (
    <MemberRowAvatar
      avatarUrl={listed?.avatarUrl ?? persona?.avatarUrl}
      name={name}
    />
  );
};
