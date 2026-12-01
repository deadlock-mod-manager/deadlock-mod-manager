import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import { useTranslation } from "react-i18next";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { heroTier, type MainRoster } from "@/lib/squads/main-priorities";
import { MainHeroTierBadge } from "./main-hero-tier-badge";
import { MainHeroTierMenu } from "./main-hero-tier-menu";

type MainHeroCardProps = {
  hero: string;
  roster: MainRoster;
  onChange: (roster: MainRoster) => void;
  /** True when the roster is full and this hero is not in it. */
  full: boolean;
};

export const MainHeroCard = ({
  hero,
  roster,
  onChange,
  full,
}: MainHeroCardProps) => {
  const { t } = useTranslation();
  const picked = roster.heroes.includes(hero);
  const tier = heroTier(roster.priorities, hero);
  const fullLabel = full
    ? t("squads.advanced.rosterFull", { hero })
    : undefined;

  return (
    <Tooltip>
      <MainHeroTierMenu hero={hero} onChange={onChange} roster={roster}>
        <TooltipTrigger asChild>
          <button
            aria-label={
              fullLabel ??
              t(`squads.advanced.heroState.${picked ? tier : "out"}`, { hero })
            }
            className='main-hero-card'
            data-picked={picked || undefined}
            data-tier={picked ? tier : undefined}
            disabled={full}
            title={fullLabel}
            type='button'>
            <HeroIcon
              className='absolute inset-0 size-full rounded-[3px]'
              hero={hero}
              variant='card'
            />
            {picked && tier !== "default" && (
              <MainHeroTierBadge size='card' tier={tier} />
            )}
            {!picked && (
              <span aria-hidden className='main-hero-card-add'>
                +
              </span>
            )}
          </button>
        </TooltipTrigger>
      </MainHeroTierMenu>
      <TooltipContent>{hero}</TooltipContent>
    </Tooltip>
  );
};
