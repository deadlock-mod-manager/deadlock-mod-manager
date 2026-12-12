import { MAX_TEAMMATES } from "@deadlock-mods/shared";
import { toSteamId64 } from "@/lib/stats/steam-id";
import type { LiveMatchStatus } from "@/types/generated/LiveMatchStatus";

/**
 * SteamID64s of the user's team in the running match, or in the last one once its lobby closed.
 * Empty without the live bridge, which is what reports the board.
 */
export const teammatesOf = (
  status: Pick<LiveMatchStatus, "scoreboard" | "lastMatch"> | undefined,
): string[] => {
  const board = status?.scoreboard ?? status?.lastMatch?.scoreboard;
  const ids = new Set<string>();
  for (const player of board?.friendly ?? []) {
    if (player.isLocal || player.accountId === null) continue;
    ids.add(toSteamId64(player.accountId));
  }
  return [...ids].sort().slice(0, MAX_TEAMMATES);
};
