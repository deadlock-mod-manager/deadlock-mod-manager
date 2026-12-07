import { useTranslation } from "react-i18next";
import { MainHeroTierBadge } from "./main-hero-tier-badge";
import { MAIN_HERO_TIER_CLASS } from "./main-hero-tier-classes";

/** How tiers rank when several friends share a skin for one hero. */
export const MainHeroesTierLegend = () => {
  const { t } = useTranslation();

  return (
    <p className='flex flex-wrap items-center gap-2.5 rounded-[10px] bg-white/[0.03] px-3 py-2.5 text-[#CFC8BC] text-xs leading-4'>
      <MainHeroTierBadge tier='top' />
      <span className={`font-semibold ${MAIN_HERO_TIER_CLASS.top.text}`}>
        {t("squads.heroes.mains.tier.top")}
      </span>
      {t("squads.heroes.mains.legend.beats")}
      <MainHeroTierBadge tier='high' />
      <span className={`font-semibold ${MAIN_HERO_TIER_CLASS.high.text}`}>
        {t("squads.heroes.mains.tier.high")}
      </span>
      {t("squads.heroes.mains.legend.rest")}
    </p>
  );
};
