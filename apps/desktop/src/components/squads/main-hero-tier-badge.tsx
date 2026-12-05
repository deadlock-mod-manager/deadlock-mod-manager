import type { MainHeroPriority } from "@/lib/squads/main-priorities";

const CHEVRON = (
  <svg viewBox='0 0 10 6'>
    <path d='M1.5 5L5 1.5 8.5 5' />
  </svg>
);

type MainHeroTierBadgeProps = {
  tier: MainHeroPriority;
  /** `card`, `chip` and `icon` pin it to the bottom-left corner of a positioned portrait. */
  size: "card" | "chip" | "icon" | "menu";
};

/** Decorative: one chevron for priority, two for top priority. The owner names the tier in words. */
export const MainHeroTierBadge = ({ tier, size }: MainHeroTierBadgeProps) => (
  <span
    aria-hidden
    className='main-tier-badge'
    data-size={size}
    data-tier={tier}>
    {CHEVRON}
    {tier === "top" && CHEVRON}
  </span>
);
