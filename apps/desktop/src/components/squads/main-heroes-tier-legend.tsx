import { useTranslation } from "react-i18next";
import { MainHeroTierBadge } from "./main-hero-tier-badge";

/** How tiers rank when several friends share a skin for one hero. */
export const MainHeroesTierLegend = () => {
  const { t } = useTranslation();

  return (
    <p className='flex flex-wrap items-center gap-2.5 rounded-[10px] bg-white/[0.03] px-3 py-2.5 text-[#CFC8BC] text-xs leading-4'>
      <MainHeroTierBadge size='menu' tier='top' />
      <span className='font-semibold text-[hsl(var(--main-tier-top))]'>
        {t("squads.redesign.heroes.mains.tier.top")}
      </span>
      {t("squads.redesign.heroes.mains.legend.beats")}
      <MainHeroTierBadge size='menu' tier='high' />
      <span className='font-semibold text-[hsl(var(--main-tier-priority))]'>
        {t("squads.redesign.heroes.mains.tier.high")}
      </span>
      {t("squads.redesign.heroes.mains.legend.rest")}
    </p>
  );
};
