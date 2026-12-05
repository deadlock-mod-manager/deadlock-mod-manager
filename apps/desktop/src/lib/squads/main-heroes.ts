import { normalizeHero } from "@deadlock-mods/shared";
import type { SteamAccount } from "@/hooks/use-steam-accounts";
import type { PlayerHeroStats } from "@/lib/stats/api";
import { STEAM_ID64_BASE } from "@/lib/stats/steam-id";

export type HeroMatches = { hero: string; matches: number };

/** Matches per hero key the picker uses; rows whose hero the catalog does not know are dropped. */
export const heroMatchCounts = (
  stats: readonly Pick<PlayerHeroStats, "hero_id" | "matches_played">[],
  heroName: (heroId: number) => string | undefined,
): HeroMatches[] => {
  const counts = new Map<string, number>();
  for (const row of stats) {
    const hero = normalizeHero(heroName(row.hero_id));
    if (hero) counts.set(hero, (counts.get(hero) ?? 0) + row.matches_played);
  }
  return [...counts].map(([hero, matches]) => ({ hero, matches }));
};

export const topHeroesByMatches = (
  stats: readonly HeroMatches[],
  limit = 3,
  minMatches = 3,
): string[] =>
  stats
    .filter((entry) => entry.matches >= minMatches)
    .sort((a, b) => b.matches - a.matches || a.hero.localeCompare(b.hero))
    .slice(0, limit)
    .map((entry) => entry.hero);

/** The signed-in Steam ID's account, else the account Steam is on, else the one seen last. */
export const suggestionAccountId = (
  steamId: string | null,
  accounts: readonly SteamAccount[],
): number | null => {
  if (steamId !== null) return Number(BigInt(steamId) - STEAM_ID64_BASE);
  const account =
    accounts.find((candidate) => candidate.isActive) ??
    [...accounts].sort((a, b) => (b.lastSeen ?? 0) - (a.lastSeen ?? 0))[0];
  return account?.accountId ?? null;
};
