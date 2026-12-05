import { MAX_MAIN_HEROES } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { useTranslation } from "react-i18next";
import { useShallow } from "zustand/react/shallow";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { heroesOutsideRoster } from "@/lib/squads/build-loadout";
import { setHeroTier } from "@/lib/squads/main-priorities";
import { loadoutInput } from "@/lib/squads/use-publish-loadout";
import { usePersistedStore } from "@/lib/store";

/** Skins on heroes outside the main roster, which squads do not get. */
export const OffRosterSkinsNotice = () => {
  const { t } = useTranslation();
  const mainHeroes = usePersistedStore((state) => state.mainHeroes);
  const mainPriorities = usePersistedStore((state) => state.mainPriorities);
  const setMainHeroes = usePersistedStore((state) => state.setMainHeroes);
  const dismissed = usePersistedStore(
    (state) => state.dismissedOffRosterHeroes,
  );
  const dismiss = usePersistedStore((state) => state.dismissOffRosterHeroes);
  const outside = usePersistedStore(
    useShallow((state) =>
      state.shareSkins ? heroesOutsideRoster(loadoutInput(state)) : [],
    ),
  );
  if (outside.every((hero) => dismissed.includes(hero))) return null;

  const rosterFull = mainHeroes.length >= MAX_MAIN_HEROES;
  const addToRoster = (hero: string) => {
    const roster = setHeroTier(
      { heroes: mainHeroes, priorities: mainPriorities },
      hero,
      "default",
    );
    setMainHeroes(roster.heroes, roster.priorities);
  };

  return (
    <div className='flex flex-col gap-2 rounded-lg border p-3'>
      <div className='flex items-start justify-between gap-2'>
        <p className='text-muted-foreground text-sm'>
          {t("squads.sharing.offRoster.title", { count: outside.length })}
        </p>
        <Button onClick={() => dismiss(outside)} size='sm' variant='ghost'>
          {t("squads.sharing.offRoster.dismiss")}
        </Button>
      </div>
      <ul className='flex flex-wrap gap-2'>
        {outside.map((hero) => (
          <li className='flex items-center gap-1.5 text-sm' key={hero}>
            <HeroIcon hero={hero} />
            {hero}
            <Button
              disabled={rosterFull}
              onClick={() => addToRoster(hero)}
              size='sm'
              variant='outline'>
              {t("squads.sharing.offRoster.addToRoster")}
            </Button>
          </li>
        ))}
      </ul>
      {rosterFull && (
        <p className='text-muted-foreground text-xs'>
          {t("squads.sharing.offRoster.rosterFull")}
        </p>
      )}
    </div>
  );
};
