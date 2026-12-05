import { DeadlockHeroes, MAX_MAIN_HEROES } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useIsHeroAvailable } from "@/hooks/use-player-stats";
import {
  addSuggestedHeroes,
  EMPTY_ROSTER,
  type MainRoster,
} from "@/lib/squads/main-priorities";
import { useSuggestedMainHeroes } from "@/lib/squads/use-suggested-main-heroes";
import { cn } from "@/lib/utils";
import { MainHeroCard } from "./main-hero-card";
import { MainHeroRoster } from "./main-hero-roster";
import { MainHeroesInfo } from "./main-heroes-info";

type MainHeroesPickerProps = {
  value: MainRoster;
  onChange: (roster: MainRoster) => void;
  /** Whose match history the suggestion reads; null falls back to the local Steam account. */
  steamId: string | null;
  /** Caps the grid's height, for dialogs. */
  scrollable?: boolean;
};

export const MainHeroesPicker = ({
  value,
  onChange,
  steamId,
  scrollable = false,
}: MainHeroesPickerProps) => {
  const { t } = useTranslation();
  const isHeroAvailable = useIsHeroAvailable();
  const suggestion = useSuggestedMainHeroes(steamId);
  const suggest = useMutation({
    mutationFn: suggestion.suggest,
    onSuccess: (heroes) => {
      if (heroes.length > 0) onChange(addSuggestedHeroes(value, heroes));
    },
  });
  const full = value.heroes.length >= MAX_MAIN_HEROES;
  // A picked hero stays listed even when the catalog hides it, so it can be unpicked.
  const heroes = useMemo(
    () =>
      [
        ...new Set([
          ...Object.values(DeadlockHeroes).filter(isHeroAvailable),
          ...value.heroes,
        ]),
      ].sort((a, b) => a.localeCompare(b)),
    [isHeroAvailable, value.heroes],
  );

  return (
    <div className='flex flex-col gap-3'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <h3 className='flex items-baseline gap-2 font-semibold text-sm'>
          {t("squads.advanced.roster")}
          <span
            aria-live='polite'
            className='font-normal text-muted-foreground'>
            {t("squads.advanced.mainHeroesPicked", {
              picked: value.heroes.length,
              max: MAX_MAIN_HEROES,
            })}
          </span>
          <MainHeroesInfo />
        </h3>
        <div className='flex flex-wrap gap-2'>
          <Button
            disabled={suggest.isPending}
            onClick={() => suggest.mutate()}
            size='sm'
            variant='outline'>
            {suggest.isPending
              ? t("squads.advanced.mainHeroesSuggesting")
              : t("squads.advanced.mainHeroesSuggest")}
          </Button>
          <Button
            disabled={value.heroes.length === 0}
            onClick={() => onChange(EMPTY_ROSTER)}
            size='sm'
            variant='outline'>
            {t("squads.advanced.mainHeroesClear")}
          </Button>
        </div>
      </div>
      <MainHeroRoster onChange={onChange} roster={value} />
      {suggest.data?.length === 0 && (
        <p className='text-muted-foreground text-sm' role='status'>
          {t("squads.advanced.mainHeroesNoHistory")}
        </p>
      )}
      <div
        className={cn(
          "border-t pt-3",
          scrollable && "max-h-[min(24rem,50vh)] overflow-y-auto",
        )}>
        <div
          aria-label={t("squads.advanced.mainHeroes")}
          className='grid grid-cols-[repeat(auto-fill,72px)] justify-center gap-2 p-4'
          role='group'>
          {heroes.map((hero) => (
            <MainHeroCard
              full={full && !value.heroes.includes(hero)}
              hero={hero}
              key={hero}
              onChange={onChange}
              roster={value}
            />
          ))}
        </div>
      </div>
    </div>
  );
};
