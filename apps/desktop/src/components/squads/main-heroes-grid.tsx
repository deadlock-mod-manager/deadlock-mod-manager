import { DeadlockHeroes } from "@deadlock-mods/shared";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useIsHeroAvailable } from "@/hooks/use-player-stats";
import type { MainRoster } from "@/lib/squads/main-priorities";
import { MainHeroCard } from "./main-hero-card";

type MainHeroesGridProps = {
  roster: MainRoster;
  onChange: (roster: MainRoster) => void;
};

/** Every hero, select-screen style; a click opens the hero's tier menu. */
export const MainHeroesGrid = ({ roster, onChange }: MainHeroesGridProps) => {
  const { t } = useTranslation();
  const isHeroAvailable = useIsHeroAvailable();
  // A picked hero stays listed even when the catalog hides it, so it can be unpicked.
  const heroes = useMemo(
    () =>
      [
        ...new Set([
          ...Object.values(DeadlockHeroes).filter(isHeroAvailable),
          ...roster.heroes,
        ]),
      ].sort((a, b) => a.localeCompare(b)),
    [isHeroAvailable, roster.heroes],
  );

  return (
    <div
      aria-label={t("squads.heroes.mains.allHeroes")}
      className='grid grid-cols-[repeat(auto-fill,72px)] justify-center gap-2 p-4'
      role='group'>
      {heroes.map((hero) => (
        <MainHeroCard
          hero={hero}
          key={hero}
          onChange={onChange}
          roster={roster}
        />
      ))}
    </div>
  );
};
