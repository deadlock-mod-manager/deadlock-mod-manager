import { TShirtIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { SkinLookPreview } from "@/components/wardrobe/skin-look-preview";
import { WardrobeLookImage } from "@/components/wardrobe/wardrobe-look-image";
import {
  heroesByTier,
  heroTier,
  type MainRoster,
} from "@/lib/squads/main-priorities";
import type { WardrobeSkin } from "@/lib/squads/wardrobe";
import { cn } from "@/lib/utils";
import { MainHeroTierBadge } from "./main-hero-tier-badge";
import { MAIN_HERO_TIER_CLASS } from "./main-hero-tier-classes";
import { MainHeroTierMenu } from "./main-hero-tier-menu";

type MainHeroRosterProps = {
  roster: MainRoster;
  onChange: (roster: MainRoster) => void;
  /** What each hero wears; a missing or null entry is the default look. */
  wornSkins: ReadonlyMap<string, WardrobeSkin | null>;
  onChangeSkin?: (hero: string) => void;
};

/** The mains as squads see them, in the order they claim a hero, with the skin each one shares. */
export const MainHeroRoster = ({
  roster,
  onChange,
  wornSkins,
  onChangeSkin,
}: MainHeroRosterProps) => {
  const { t } = useTranslation();

  if (roster.heroes.length === 0) {
    return (
      <p className='rounded-md border border-dashed px-3 py-2 text-muted-foreground text-sm'>
        {t("squads.advanced.mainHeroesNone")}
      </p>
    );
  }

  return (
    <ul
      aria-label={t("squads.heroes.mains.shared")}
      className='flex flex-wrap gap-2'>
      {heroesByTier(roster.heroes, roster.priorities).map((hero) => {
        const tier = heroTier(roster.priorities, hero);
        const skin = wornSkins.get(hero) ?? null;
        return (
          <li
            className='flex items-center rounded-md border border-primary/40 bg-primary/10'
            key={hero}>
            <MainHeroTierMenu hero={hero} onChange={onChange} roster={roster}>
              <button
                aria-label={`${t(`squads.advanced.heroState.${tier}`, { hero })}, ${skin?.name ?? t("squads.heroes.mains.defaultLook")}`}
                className='flex items-center gap-2 rounded-l-md py-1 pr-2 pl-1.5 text-left transition-colors only:rounded-md hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-primary/10'
                type='button'>
                <span className='relative shrink-0'>
                  <SkinLookPreview hero={hero} skin={skin}>
                    <span className='block h-10 w-[30px] overflow-hidden rounded-md bg-muted'>
                      <WardrobeLookImage
                        defaultArt='card'
                        hero={hero}
                        mod={skin}
                      />
                    </span>
                  </SkinLookPreview>
                  {tier !== "default" && (
                    <span className='absolute -bottom-0.5 -left-1.5'>
                      <MainHeroTierBadge tier={tier} />
                    </span>
                  )}
                </span>
                <span className='flex min-w-0 flex-col'>
                  <span
                    className={cn(
                      "max-w-28 truncate font-semibold text-sm leading-4",
                      MAIN_HERO_TIER_CLASS[tier].text,
                    )}>
                    {hero}
                  </span>
                  <span className='max-w-28 truncate text-muted-foreground text-xs leading-4'>
                    {skin?.name ?? t("squads.heroes.mains.defaultLook")}
                  </span>
                </span>
              </button>
            </MainHeroTierMenu>
            {onChangeSkin && (
              <button
                aria-haspopup='dialog'
                aria-label={t("squads.heroes.mains.changeSkinLabel", {
                  hero,
                })}
                className='flex size-8 items-center justify-center self-stretch rounded-r-md border-primary/30 border-l text-muted-foreground transition-colors hover:bg-primary/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
                onClick={() => onChangeSkin(hero)}
                title={t("squads.heroes.mains.changeSkin")}
                type='button'>
                <TShirtIcon aria-hidden className='size-4' />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
};
