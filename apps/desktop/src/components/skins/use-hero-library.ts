import { DeadlockHeroes } from "@deadlock-mods/shared";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { HeroLibrary, HeroListEntry } from "@/components/skins/types";
import { useWardrobeCatalog } from "@/components/wardrobe/use-wardrobe-catalog";
import { useGameRunning } from "@/hooks/use-mod-health";
import { useIsHeroAvailable } from "@/hooks/use-player-stats";
import { groupModsByHero } from "@/lib/mods/hero-mods";
import { isHeroInShuffle } from "@/lib/mods/hero-shuffle";
import type { ShuffleSelection } from "@/lib/mods/hero-shuffle.types";
import { filterHiddenNSFWItems } from "@/lib/mods/nsfw-visibility";
import { randomizerPool } from "@/lib/mods/skin-randomizer";
import { nextMatchSkinsOn } from "@/lib/next-match-skins";
import { loadedLook } from "@/lib/squads/wardrobe";
import { usePersistedStore } from "@/lib/store";
import type { LocalMod } from "@/types/mods";

const KNOWN_HEROES: ReadonlySet<string> = new Set(
  Object.values(DeadlockHeroes),
);

/**
 * Every hero with what it wears, and the library behind it. While `changing`,
 * it stays as it was: a mod being installed belongs to no hero until it is done,
 * and its card would vanish in between.
 */
export const useHeroLibrary = (
  selection: ShuffleSelection,
  changing: boolean,
): HeroLibrary => {
  const { t } = useTranslation();
  const localMods = usePersistedStore((state) => state.localMods);
  const [settledMods, setSettledMods] = useState(localMods);
  if (!changing && settledMods !== localMods) setSettledMods(localMods);
  const hideNSFW = usePersistedStore((state) => state.nsfwSettings.hideNSFW);
  const hiddenHeroMods = usePersistedStore((state) => state.hiddenHeroMods);
  const includeExtras = usePersistedStore((state) => state.heroExtrasEnabled);
  const swapsOn = usePersistedStore(nextMatchSkinsOn);
  const gameRunning = useGameRunning();
  const isHeroAvailable = useIsHeroAvailable();
  const { pickedHeroes, picks, loaded, overlayPicks } = useWardrobeCatalog(
    gameRunning && swapsOn ? "nextMatch" : null,
  );

  const removed = useMemo(
    () => new Set(Object.keys(hiddenHeroMods)),
    [hiddenHeroMods],
  );
  const groups = useMemo(
    () => groupModsByHero(settledMods, { includeExtras, hidden: removed }),
    [settledMods, includeExtras, removed],
  );
  const isVisible = useMemo(() => {
    const shown = new Set(filterHiddenNSFWItems(settledMods, hideNSFW));
    return (mod: LocalMod) => shown.has(mod);
  }, [settledMods, hideNSFW]);

  const entries = useMemo(() => {
    // Manual overrides may name heroes outside the enum, and an unreleased hero
    // still shows once the user has mods for it.
    const heroes = [
      ...[...KNOWN_HEROES].filter(
        (hero) => isHeroAvailable(hero) || groups.has(hero),
      ),
      ...[...groups.keys()].filter((hero) => !KNOWN_HEROES.has(hero)).sort(),
    ];
    const nameOf = (mod: LocalMod | undefined) =>
      mod && isVisible(mod) ? mod.name : t("wardrobe.hiddenSkin");
    const all = heroes.map((hero): HeroListEntry => {
      const group = groups.get(hero);
      const inGame = loadedLook(hero, picks.get(hero), loaded, overlayPicks);
      const inShuffle =
        group !== undefined && isHeroInShuffle(hero, group, selection);
      return {
        hero,
        modCount: group
          ? [...group.skins, ...group.sounds, ...group.extras].filter(isVisible)
              .length
          : 0,
        wearing:
          inGame === undefined
            ? (group?.activeSkins.map(nameOf) ?? [])
            : inGame === null
              ? []
              : [nameOf(group?.skins.find((mod) => mod.remoteId === inGame))],
        shuffle: inShuffle
          ? {
              count: randomizerPool(hero, group, selection).length,
              paused: !selection.skinRandomizerEnabled,
            }
          : null,
        pending: pickedHeroes.has(hero),
      };
    });
    const isListed = (entry: HeroListEntry) =>
      entry.modCount > 0 || entry.shuffle !== null;
    return [
      ...all.filter(isListed),
      ...all.filter((entry) => !isListed(entry)),
    ];
  }, [
    groups,
    isHeroAvailable,
    isVisible,
    loaded,
    overlayPicks,
    pickedHeroes,
    picks,
    selection,
    t,
  ]);

  return { entries, groups, isVisible, mods: settledMods, removed };
};
