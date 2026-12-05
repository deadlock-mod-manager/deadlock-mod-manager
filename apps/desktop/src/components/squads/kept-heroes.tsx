import { Button } from "@deadlock-mods/ui/components/button";
import { useTranslation } from "react-i18next";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { usePersistedStore } from "@/lib/store";

/** Heroes where the user's own skin always stays on, until friends' skins are allowed there again. */
export const KeptHeroes = () => {
  const { t } = useTranslation();
  const kept = usePersistedStore((state) => state.keepOwnSkinHeroes);
  const setKeepOwnSkin = usePersistedStore((state) => state.setKeepOwnSkin);

  return (
    <div className='flex flex-col gap-2'>
      <p className='font-bold text-sm'>{t("squads.advanced.keptHeroes")}</p>
      {kept.length === 0 ? (
        <p className='text-muted-foreground text-sm'>
          {t("squads.advanced.keptHeroesEmpty")}
        </p>
      ) : (
        <ul className='flex flex-col gap-2'>
          {kept.map((hero) => (
            <li
              className='flex flex-wrap items-center justify-between gap-2 text-sm'
              key={hero}>
              <span className='flex min-w-0 items-center gap-1.5'>
                <HeroIcon hero={hero} />
                {hero}
              </span>
              <Button
                onClick={() => setKeepOwnSkin(hero, false)}
                size='sm'
                variant='outline'>
                {t("squads.advanced.allowFriendsSkins")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
