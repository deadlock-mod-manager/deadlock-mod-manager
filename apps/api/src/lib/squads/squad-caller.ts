import type {
  SquadFriendRow,
  SquadProfileRow,
  SquadRepository,
} from "@deadlock-mods/database";
import { ORPCError } from "@orpc/server";
import { SEEN_WRITE_INTERVAL_MS } from "./friends-squad";

export type SquadCaller = { userId: string; steamId: string };

/** Squads identify people by Steam ID, which only a linked Steam account proves. */
export const requireSquadCaller = async (
  squads: SquadRepository,
  userId: string,
): Promise<SquadCaller> => {
  const steamId = await squads.steamIdOf(userId);
  if (!steamId) {
    throw new ORPCError("FORBIDDEN", {
      message: "Link a Steam account to use Squads",
      data: { reason: "steamNotLinked" },
    });
  }
  return { userId, steamId };
};

export type FriendsView = {
  profile: SquadProfileRow | null;
  friends: SquadFriendRow[];
  now: Date;
};

/** Marks the caller as seen, then loads what both friend listings show. */
export const loadFriendsView = async (
  squads: SquadRepository,
  userId: string,
): Promise<FriendsView> => {
  const now = new Date();
  const [profile, friends] = await Promise.all([
    squads.touch(userId, now, SEEN_WRITE_INTERVAL_MS),
    squads.listFriends(userId),
  ]);
  return { profile, friends, now };
};
