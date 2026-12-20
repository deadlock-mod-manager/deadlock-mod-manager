import type { Squad, SquadMember } from "@deadlock-mods/shared";
import { memberStatus } from "@/lib/squads/presence";

export type OnlineFriends = {
  online: number;
  playing: number;
  total: number;
  playingMembers: SquadMember[];
};

/** Friends across every squad, each counted once; null when there are none or the server does not report presence. */
export const countOnlineFriends = (
  squads: Squad[],
  selfSteamId: string,
  now: number,
): OnlineFriends | null => {
  const friends = new Map<string, SquadMember>();
  for (const squad of squads) {
    for (const member of squad.members) {
      if (member.steamId !== selfSteamId) {
        friends.set(member.steamId, member);
      }
    }
  }
  const members = [...friends.values()];
  const statuses = members.map((member) =>
    memberStatus(member.lastSeenAt, member.inGame, now),
  );
  if (statuses.every((status) => status === "unknown")) return null;
  const playingMembers = members.filter(
    (_member, index) => statuses[index] === "playing",
  );
  const playing = playingMembers.length;
  return {
    online: statuses.filter((status) => status === "online").length + playing,
    playing,
    total: statuses.length,
    playingMembers,
  };
};
