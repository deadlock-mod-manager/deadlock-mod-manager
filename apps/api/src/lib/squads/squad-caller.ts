import type { SquadRepository } from "@deadlock-mods/database";
import { ORPCError } from "@orpc/server";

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
