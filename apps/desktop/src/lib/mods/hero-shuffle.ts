import type { HeroModGroup } from "@/lib/mods/hero-mods";
import type {
  HeroGroups,
  ShuffleSelection,
} from "@/lib/mods/hero-shuffle.types";
import {
  canRandomizeMod,
  isRandomizedPool,
  randomizerPool,
} from "@/lib/mods/skin-randomizer";
import type { LocalMod } from "@/types/mods";

/**
 * Heroes set up before they had a mode of their own have no entry; they
 * shuffled whenever their pool was big enough.
 */
const isHeroInShuffle = (
  hero: string,
  group: HeroModGroup<LocalMod>,
  selection: ShuffleSelection,
): boolean =>
  selection.shuffleHeroes[hero] ??
  isRandomizedPool(randomizerPool(hero, group, selection));

export const heroesInShuffle = (
  groups: HeroGroups,
  selection: ShuffleSelection,
): string[] =>
  [...groups]
    .filter(([hero, group]) => isHeroInShuffle(hero, group, selection))
    .map(([hero]) => hero);

export const isShufflePaused = (
  groups: HeroGroups,
  selection: ShuffleSelection,
): boolean =>
  !selection.skinRandomizerEnabled &&
  heroesInShuffle(groups, selection).length > 0;

/** Whether the next modded launch rolls a skin for this hero. */
export const rollsOnLaunch = (
  hero: string,
  group: HeroModGroup<LocalMod>,
  selection: ShuffleSelection,
): boolean =>
  selection.skinRandomizerEnabled &&
  selection.shuffleHeroes[hero] !== false &&
  isRandomizedPool(randomizerPool(hero, group, selection));

const canShuffleHero = (group: HeroModGroup<LocalMod>): boolean =>
  group.skins.some(canRandomizeMod);

/**
 * Puts heroes in Shuffle. One that has no usable ticks yet gets its default look
 * and every skin that can shuffle. Shuffle starts with the first hero, but one
 * more hero does not end a pause.
 */
export const withHeroesInShuffle = (
  groups: HeroGroups,
  selection: ShuffleSelection,
  heroes: readonly string[],
): ShuffleSelection => {
  const next = {
    skinRandomizerEnabled: !isShufflePaused(groups, selection),
    shuffleHeroes: { ...selection.shuffleHeroes },
    randomizerSkins: { ...selection.randomizerSkins },
    randomizerDefaultHeroes: { ...selection.randomizerDefaultHeroes },
  };
  for (const hero of heroes) {
    const group = groups.get(hero);
    if (!group || !canShuffleHero(group)) continue;
    next.shuffleHeroes[hero] = true;
    if (isRandomizedPool(randomizerPool(hero, group, selection))) continue;
    next.randomizerDefaultHeroes[hero] = true;
    for (const skin of group.skins.filter(canRandomizeMod)) {
      next.randomizerSkins[skin.remoteId] = true;
    }
  }
  return next;
};

/** Takes heroes out of Shuffle and keeps their ticks for when they go back in. */
export const withHeroesOutOfShuffle = (
  selection: ShuffleSelection,
  heroes: readonly string[],
): ShuffleSelection => ({
  ...selection,
  shuffleHeroes: {
    ...selection.shuffleHeroes,
    ...Object.fromEntries(heroes.map((hero) => [hero, false])),
  },
});
