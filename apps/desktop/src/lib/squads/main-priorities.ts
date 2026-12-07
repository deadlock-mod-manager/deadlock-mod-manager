import type { MAIN_HERO_PRIORITIES } from "@deadlock-mods/shared";
import { MAX_MAIN_HEROES } from "@deadlock-mods/shared";

export type MainHeroPriority = (typeof MAIN_HERO_PRIORITIES)[number];
export type MainPriorities = Readonly<Record<string, MainHeroPriority>>;
/** `default` is a main with no priority raised. */
export type MainHeroTier = MainHeroPriority | "default";

export type MainRoster = {
  heroes: readonly string[];
  priorities: MainPriorities;
};

export const EMPTY_ROSTER: MainRoster = { heroes: [], priorities: {} };

export const TIER_RANK = { default: 0, high: 1, top: 2 } satisfies Record<
  MainHeroTier,
  number
>;

export const heroTier = (
  priorities: MainPriorities | undefined,
  hero: string,
): MainHeroTier => priorities?.[hero] ?? "default";

/** Only mains carry a tier. */
export const pruneMainPriorities = (
  heroes: readonly string[],
  priorities: MainPriorities,
): Record<string, MainHeroPriority> =>
  Object.fromEntries(
    Object.entries(priorities).filter(([hero]) => heroes.includes(hero)),
  );

/** `null` takes the hero out of the roster; adding past the limit changes nothing. */
export const setHeroTier = (
  roster: MainRoster,
  hero: string,
  tier: MainHeroTier | null,
): MainRoster => {
  const picked = roster.heroes.includes(hero);
  if (!picked && (tier === null || roster.heroes.length >= MAX_MAIN_HEROES)) {
    return roster;
  }
  const heroes =
    tier === null
      ? roster.heroes.filter((other) => other !== hero)
      : picked
        ? roster.heroes
        : [...roster.heroes, hero];
  const others = pruneMainPriorities(
    heroes.filter((other) => other !== hero),
    roster.priorities,
  );
  return {
    heroes,
    priorities:
      tier === null || tier === "default"
        ? others
        : { ...others, [hero]: tier },
  };
};

/** Top priority first, then priority, then the rest, each by name. */
export const heroesByTier = (
  heroes: readonly string[],
  priorities: MainPriorities | undefined,
): string[] =>
  [...heroes].sort(
    (a, b) =>
      TIER_RANK[heroTier(priorities, b)] - TIER_RANK[heroTier(priorities, a)] ||
      a.localeCompare(b),
  );

const SUGGESTED_TIERS: readonly MainHeroPriority[] = ["top", "high", "high"];

/**
 * Adds the most played heroes, most played first: the first becomes top
 * priority and the next two priority. A tier the user already raised higher stays.
 */
export const addSuggestedHeroes = (
  roster: MainRoster,
  mostPlayed: readonly string[],
): MainRoster =>
  mostPlayed.reduce((next, hero, index) => {
    const suggested = SUGGESTED_TIERS[index] ?? "default";
    const current = next.heroes.includes(hero)
      ? heroTier(next.priorities, hero)
      : "default";
    return setHeroTier(
      next,
      hero,
      TIER_RANK[current] > TIER_RANK[suggested] ? current : suggested,
    );
  }, roster);
