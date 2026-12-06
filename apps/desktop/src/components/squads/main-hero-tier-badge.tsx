import type { MainHeroTier } from "@/lib/squads/main-priorities";
import { cn } from "@/lib/utils";
import { MAIN_HERO_TIER_CLASS } from "./main-hero-tier-classes";

const CHEVRON = (
  <svg viewBox='0 0 10 6'>
    <path d='M1.5 5L5 1.5 8.5 5' />
  </svg>
);

type MainHeroTierBadgeProps = {
  tier: MainHeroTier;
};

/** Decorative: one chevron for priority, two for top priority, nothing for the default tier. The owner names the tier in words. */
export const MainHeroTierBadge = ({ tier }: MainHeroTierBadgeProps) => {
  if (tier === "default") return null;

  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none mx-px flex min-h-[13px] w-3.5 flex-col items-center justify-center gap-px rounded-[2px_5px_2px_2px] border border-[hsl(var(--main-tier-ink))] px-0 py-[1.5px] [&_svg]:block [&_svg]:h-[5px] [&_svg]:w-2 [&_svg]:fill-none [&_svg]:stroke-[hsl(var(--main-tier-ink))] [&_svg]:stroke-[2.4] [&_svg]:[stroke-linecap:round] [&_svg]:[stroke-linejoin:round]",
        MAIN_HERO_TIER_CLASS[tier].badge,
      )}
      data-tier={tier}>
      {CHEVRON}
      {tier === "top" && CHEVRON}
    </span>
  );
};
