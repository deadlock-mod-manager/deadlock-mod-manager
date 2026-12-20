import { normalizeHero } from "@deadlock-mods/shared";
import {
  heroesByTier,
  heroTier,
  type MainHeroPriority,
  type MainHeroTier,
  type MainPriorities,
} from "./main-priorities";

export type MemberMain = { hero: string; tier: MainHeroTier };

/**
 * A member's mains as hero names, each once, in the roster strip's order; empty
 * when they picked none or the server does not say. Older servers send no tiers.
 */
export const memberMains = (
  mains: readonly string[] | null | undefined,
  priorities?: MainPriorities | null,
): MemberMain[] => {
  const heroes: string[] = [];
  const named: Record<string, MainHeroPriority> = {};
  for (const hero of mains ?? []) {
    const name = normalizeHero(hero) ?? hero;
    if (heroes.includes(name)) continue;
    heroes.push(name);
    const priority = priorities?.[hero];
    if (priority) named[name] = priority;
  }
  return heroesByTier(heroes, named).map((hero) => ({
    hero,
    tier: heroTier(named, hero),
  }));
};
