import { DeadlockHeroes, MAX_MAIN_HEROES } from "@deadlock-mods/shared";
import { PlusIcon } from "@phosphor-icons/react";
import { type Ref, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useIsHeroAvailable } from "@/hooks/use-player-stats";
import { type MainRoster, setHeroTier } from "@/lib/squads/main-priorities";
import { HeroPortrait } from "./hero-portrait";

const COLLAPSED_PORTRAIT_COUNT = 10;

type MainHeroesPrivateHeroesProps = {
  roster: MainRoster;
  onChange: (roster: MainRoster) => void;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  listRef: Ref<HTMLUListElement>;
};

/** Heroes outside the roster; a click makes one a main. */
export const MainHeroesPrivateHeroes = ({
  roster,
  onChange,
  expanded,
  onExpandedChange,
  listRef,
}: MainHeroesPrivateHeroesProps) => {
  const { t } = useTranslation();
  const isHeroAvailable = useIsHeroAvailable();
  const full = roster.heroes.length >= MAX_MAIN_HEROES;
  const heroes = useMemo(
    () =>
      Object.values(DeadlockHeroes)
        .filter(
          (hero) => isHeroAvailable(hero) && !roster.heroes.includes(hero),
        )
        .sort((a, b) => a.localeCompare(b)),
    [isHeroAvailable, roster.heroes],
  );
  const shown = expanded ? heroes : heroes.slice(0, COLLAPSED_PORTRAIT_COUNT);

  return (
    <section
      aria-labelledby='main-heroes-private-title'
      className='flex flex-col gap-6'>
      <h3
        className='flex items-center gap-2 pt-1.5 font-bold text-[#A39C90] text-[11px] leading-[14px]'
        id='main-heroes-private-title'>
        <span className='uppercase tracking-[1px]'>
          {roster.heroes.length === 0
            ? t("squads.redesign.heroes.mains.others")
            : t("squads.redesign.heroes.mains.private")}
        </span>
        <span className='font-mono'>{heroes.length}</span>
      </h3>
      <ul className='flex flex-wrap gap-3' ref={listRef}>
        {shown.map((hero) => {
          const label = full
            ? t("squads.advanced.rosterFull", { hero })
            : t("squads.redesign.heroes.mains.addHero", { hero });
          return (
            <li key={hero}>
              <button
                aria-label={label}
                className='group flex flex-col items-center gap-1.5 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50'
                disabled={full}
                onClick={() => onChange(setHeroTier(roster, hero, "default"))}
                title={label}
                type='button'>
                <span className='relative flex h-[98px] w-[72px] items-end justify-end overflow-hidden rounded-[10px] border border-white/[0.08] bg-muted p-1.5 transition-colors group-hover:border-white/30 group-focus-visible:ring-2 group-focus-visible:ring-ring'>
                  <HeroPortrait hero={hero} />
                  <span className='relative flex size-7 items-center justify-center rounded-full bg-primary text-primary-foreground'>
                    <PlusIcon aria-hidden className='size-3' weight='bold' />
                  </span>
                </span>
                <span className='max-w-[72px] truncate font-semibold text-[11px] text-muted-foreground leading-[14px] group-hover:text-foreground'>
                  {hero}
                </span>
              </button>
            </li>
          );
        })}
        {heroes.length > COLLAPSED_PORTRAIT_COUNT && (
          <li>
            <button
              aria-expanded={expanded}
              className='flex h-[98px] w-24 items-center justify-center rounded-[10px] border bg-white/[0.04] px-2 font-bold text-foreground text-xs transition-colors hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
              onClick={() => onExpandedChange(!expanded)}
              type='button'>
              {expanded
                ? t("squads.redesign.heroes.mains.showFewer")
                : t("squads.redesign.heroes.mains.showAll", {
                    count: heroes.length,
                  })}
            </button>
          </li>
        )}
      </ul>
    </section>
  );
};
