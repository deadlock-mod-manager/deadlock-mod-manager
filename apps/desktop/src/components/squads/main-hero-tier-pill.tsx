import { CaretDownIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { heroTier, type MainRoster } from "@/lib/squads/main-priorities";
import { cn } from "@/lib/utils";
import { MainHeroTierBadge } from "./main-hero-tier-badge";
import { MainHeroTierMenu } from "./main-hero-tier-menu";

type MainHeroTierPillProps = {
  hero: string;
  roster: MainRoster;
  onChange: (roster: MainRoster) => void;
};

/** A main's tier on its card, opening the tier menu. */
export const MainHeroTierPill = ({
  hero,
  roster,
  onChange,
}: MainHeroTierPillProps) => {
  const { t } = useTranslation();
  const tier = heroTier(roster.priorities, hero);

  return (
    <MainHeroTierMenu hero={hero} onChange={onChange} roster={roster}>
      <button
        aria-label={t(`squads.advanced.heroState.${tier}`, { hero })}
        className='flex h-7 items-center gap-[5px] rounded-full border border-white/20 bg-[rgb(11_10_9/0.8)] px-2 transition-colors hover:border-white/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:border-white/40'
        type='button'>
        {tier !== "default" && <MainHeroTierBadge size='menu' tier={tier} />}
        <span
          className={cn(
            "font-bold text-[11px]",
            tier === "top" && "text-[hsl(var(--main-tier-top))]",
            tier === "high" && "text-[hsl(var(--main-tier-priority))]",
            tier === "default" && "text-foreground",
          )}>
          {t(`squads.redesign.heroes.mains.tier.${tier}`)}
        </span>
        <CaretDownIcon aria-hidden className='size-[11px]' weight='bold' />
      </button>
    </MainHeroTierMenu>
  );
};
