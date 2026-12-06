import { useSteamFriends } from "@/hooks/use-steam-friends";
import { useSteamPersona } from "@/lib/squads/steam-profile-lookup";
import { MemberRowAvatar } from "./member-row-avatar";

type MemberRowFriendAvatarProps = {
  name: string;
  steamId: string;
  /** Whose Steam friends list to read the avatar from. */
  ownSteamId: string;
};

/** A friend's Steam avatar from the local friends list, else Steam's current one through the DMM API. */
export const MemberRowFriendAvatar = ({
  name,
  steamId,
  ownSteamId,
}: MemberRowFriendAvatarProps) => {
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
