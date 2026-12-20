import { groupModsByHero, type HeroSelectableMod } from "@/lib/mods/hero-mods";
import { ModStatus } from "@/types/mods";

export type SkinCandidate = Omit<HeroSelectableMod, "status">;

/** True when the receiver's own hero resolution files `mod` as a skin of exactly `heroKey`. */
export const isSkinForHero = (mod: SkinCandidate, heroKey: string): boolean => {
  // A catalog record has no local status; any selectable one lets the hero page rules apply.
  const groups = groupModsByHero([{ ...mod, status: ModStatus.Downloaded }], {
    includeExtras: false,
    hidden: new Set(),
  });
  return (groups.get(heroKey)?.skins.length ?? 0) > 0;
};
