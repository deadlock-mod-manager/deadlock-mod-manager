import { type ReactNode, useState } from "react";
import { ShuffleHeroRow } from "@/components/skins/shuffle-hero-row";
import { ShuffleSummary } from "@/components/skins/shuffle-summary";
import type { HeroLibrary } from "@/components/skins/types";
import type { useShuffle } from "@/components/skins/use-shuffle";
import type { HeroModGroup } from "@/lib/mods/hero-mods";
import {
  canShuffleHero,
  heroesInShuffle,
  withHeroesInShuffle,
  withHeroesOutOfShuffle,
} from "@/lib/mods/hero-shuffle";
import type { ShuffleSelection } from "@/lib/mods/hero-shuffle.types";
import { isRandomizedPool, randomizerPool } from "@/lib/mods/skin-randomizer";
import type { LocalMod } from "@/types/mods";

interface ShuffleTabProps {
  library: HeroLibrary;
  /** Heroes the search matches. */
  visibleHeroes: string[];
  /** Shown in place of the list when the search finds no hero. */
  noMatch: ReactNode;
  shuffle: ReturnType<typeof useShuffle>;
  busy: boolean;
}

export const ShuffleTab = ({
  library: { groups, isVisible },
  visibleHeroes,
  noMatch,
  busy,
  shuffle: { selection, change, progress },
}: ShuffleTabProps) => {
  const inShuffle = new Set(heroesInShuffle(groups, selection));
  // Heroes in Shuffle come first as of opening the tab, so a row stays where it
  // is when it is switched.
  const [firstHeroes] = useState(inShuffle);
  const [beforeAll, setBeforeAll] = useState<{
    selection: ShuffleSelection;
    added: number;
  } | null>(null);

  const rows = visibleHeroes
    .flatMap((hero) => {
      const group = groups.get(hero);
      return group && (group.skins.some(isVisible) || inShuffle.has(hero))
        ? [{ hero, group }]
        : [];
    })
    .sort(
      (a, b) =>
        Number(firstHeroes.has(b.hero)) - Number(firstHeroes.has(a.hero)) ||
        a.hero.localeCompare(b.hero),
    );
  const canOffer = (group: HeroModGroup<LocalMod>) =>
    canShuffleHero({ ...group, skins: group.skins.filter(isVisible) });
  const missing = [...groups]
    .filter(([hero, group]) => canOffer(group) && !inShuffle.has(hero))
    .map(([hero]) => hero);

  const update = (next: ShuffleSelection) => {
    setBeforeAll(null);
    change(next);
  };

  return (
    <div className='flex flex-col gap-4'>
      <ShuffleSummary
        added={beforeAll?.added ?? null}
        canAddAll={missing.length > 0}
        busy={busy}
        count={inShuffle.size}
        rolling={
          [...groups].filter(
            ([hero, group]) =>
              inShuffle.has(hero) &&
              isRandomizedPool(randomizerPool(hero, group, selection)),
          ).length
        }
        onAddAll={() => {
          change(withHeroesInShuffle(groups, selection, missing, isVisible));
          setBeforeAll({ selection, added: missing.length });
        }}
        onChange={update}
        onUndo={() => beforeAll && update(beforeAll.selection)}
        progress={progress}
        selection={selection}
      />
      {noMatch || (
        <ul className='grid grid-cols-[repeat(auto-fill,minmax(min(100%,430px),1fr))] gap-x-3 gap-y-2.5'>
          {rows.map(({ hero, group }) => (
            <ShuffleHeroRow
              canTurnOn={canOffer(group)}
              disabled={busy || progress !== null}
              group={group}
              hero={hero}
              isOn={inShuffle.has(hero)}
              isVisible={isVisible}
              key={hero}
              onToggle={(isOn) =>
                update(
                  isOn
                    ? withHeroesInShuffle(groups, selection, [hero], isVisible)
                    : withHeroesOutOfShuffle(selection, [hero]),
                )
              }
              selection={selection}
            />
          ))}
        </ul>
      )}
    </div>
  );
};
