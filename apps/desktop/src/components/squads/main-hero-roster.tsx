import { useTranslation } from "react-i18next";
import { HeroIcon } from "@/components/heroes/hero-icon";
import {
  heroesByTier,
  heroTier,
  type MainRoster,
} from "@/lib/squads/main-priorities";
import { cn } from "@/lib/utils";
import { MainHeroTierBadge } from "./main-hero-tier-badge";
import { MainHeroTierMenu } from "./main-hero-tier-menu";

type MainHeroRosterProps = {
  roster: MainRoster;
  onChange: (roster: MainRoster) => void;
};

/** The picked heroes as squads see them, in the order they claim a hero. */
export const MainHeroRoster = ({ roster, onChange }: MainHeroRosterProps) => {
  const { t } = useTranslation();

  if (roster.heroes.length === 0) {
    return (
      <p className='rounded-md border border-dashed px-3 py-2 text-muted-foreground text-sm'>
        {t("squads.advanced.rosterEmpty")}
      </p>
    );
  }

  return (
    <ul
      aria-label={t("squads.advanced.roster")}
      className='flex flex-wrap gap-1.5'>
      {heroesByTier(roster.heroes, roster.priorities).map((hero) => {
        const tier = heroTier(roster.priorities, hero);
        return (
          <li key={hero}>
            <MainHeroTierMenu hero={hero} onChange={onChange} roster={roster}>
              <button
                aria-label={t(`squads.advanced.heroState.${tier}`, { hero })}
                className={cn(
                  "flex items-center gap-[7px] rounded-md border border-primary/40 bg-primary/10 py-[3px] pr-2 pl-1 text-sm transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:border-primary",
                  tier !== "default" && "pl-3",
                )}
                type='button'>
                <span className='relative shrink-0'>
                  <HeroIcon className='size-8' hero={hero} />
                  {tier !== "default" && (
                    <MainHeroTierBadge size='chip' tier={tier} />
                  )}
                </span>
                <span className='max-w-24 truncate'>{hero}</span>
              </button>
            </MainHeroTierMenu>
          </li>
        );
      })}
    </ul>
  );
};
