import { RuntimeError } from "@deadlock-mods/common/client-errors";
import { useHeroCatalog, usePlayerScopedQuery } from "@/hooks/use-player-stats";
import { useSteamAccounts } from "@/hooks/use-steam-accounts";
import { getPlayerHeroStats, type PlayerHeroStats } from "@/lib/stats/api";
import { STATS_TTL } from "@/lib/stats/cache";
import {
  heroMatchCounts,
  suggestionAccountId,
  topHeroesByMatches,
} from "./main-heroes";

const SUGGESTION_TIMEOUT_MS = 5_000;

const withTimeout = <T>(promise: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new RuntimeError("Match history did not load in time")),
      SUGGESTION_TIMEOUT_MS,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

/**
 * The user's most played heroes, from the public stats API. Runs only when
 * `enabled` or through `suggest`; nothing goes to the sync server.
 */
export const useSuggestedMainHeroes = (
  steamId: string | null,
  enabled = false,
) => {
  const accounts = useSteamAccounts();
  const { heroesById } = useHeroCatalog();
  const query = usePlayerScopedQuery(
    suggestionAccountId(steamId, accounts.data ?? []),
    { key: "hero-stats", ttl: STATS_TTL.heroStats, enabled, retry: false },
    (accountId) => withTimeout(getPlayerHeroStats(accountId)),
  );
  const topHeroes = (stats: readonly PlayerHeroStats[] = []) =>
    topHeroesByMatches(
      heroMatchCounts(stats, (heroId) => heroesById.get(heroId)?.name),
    );

  return {
    heroes: topHeroes(query.data?.data),
    isFetching: query.isFetching,
    /** Empty when there is no match history or it could not be loaded. */
    suggest: async () => topHeroes((await query.refetch()).data?.data),
  };
};
