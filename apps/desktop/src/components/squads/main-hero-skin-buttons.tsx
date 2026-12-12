import { TShirtIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { memberMains } from "@/lib/squads/member-mains";
import { usePersistedStore } from "@/lib/store";
import { useWardrobeDialog } from "@/lib/wardrobe-dialog";

export const MainHeroSkinButtons = ({
  canPick = true,
}: {
  canPick?: boolean;
}) => {
  const { t } = useTranslation();
  const heroes = usePersistedStore((state) => state.mainHeroes);
  const priorities = usePersistedStore((state) => state.mainPriorities);
  const showPicker = useWardrobeDialog((state) => state.show);
  if (heroes.length === 0) return null;

  return (
    <ul className='flex flex-wrap gap-1.5'>
      {memberMains(heroes, priorities).map(({ hero }) => (
        <li key={hero}>
          <button
            aria-haspopup={canPick ? "dialog" : undefined}
            aria-label={
              canPick
                ? t("squads.heroes.mains.changeSkinLabel", { hero })
                : undefined
            }
            className='flex items-center gap-2 rounded-md border bg-foreground/[0.04] py-1 pr-2.5 pl-1 font-medium text-xs transition-colors enabled:hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
            disabled={!canPick}
            onClick={(event) => showPicker(event.currentTarget, hero)}
            title={canPick ? t("squads.heroes.mains.changeSkin") : undefined}
            type='button'>
            <HeroIcon
              className='h-7 w-[21px] rounded-[4px]'
              hero={hero}
              variant='card'
            />
            {hero}
            {canPick && (
              <TShirtIcon
                aria-hidden
                className='size-3.5 text-muted-foreground'
              />
            )}
          </button>
        </li>
      ))}
    </ul>
  );
};
