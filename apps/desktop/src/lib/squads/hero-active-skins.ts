import { groupModsByHero, type HeroSelectableMod } from "@/lib/mods/hero-mods";

/** The skins installed on each hero, as the next-match engine groups them. */
export const heroActiveSkins = <T extends HeroSelectableMod>(
  mods: T[],
): Map<string, T[]> =>
  new Map(
    [...groupModsByHero(mods, { includeExtras: false, hidden: new Set() })].map(
      ([heroKey, group]) => [heroKey, group.activeSkins],
    ),
  );
