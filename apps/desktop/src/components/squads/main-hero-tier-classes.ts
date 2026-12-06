import type { MainHeroTier } from "@/lib/squads/main-priorities";

/** The tier colours of the main heroes; the default tier takes no accent. */
export const MAIN_HERO_TIER_CLASS = {
  top: {
    text: "text-[hsl(var(--main-tier-top))]",
    border: "border-[hsl(var(--main-tier-top))]",
    badge:
      "bg-[hsl(var(--main-tier-top))] shadow-[0_0_6px_hsl(var(--main-tier-top)/0.6)]",
  },
  high: {
    text: "text-[hsl(var(--main-tier-priority))]",
    border: "border-[hsl(var(--main-tier-priority))]",
    badge:
      "bg-[hsl(var(--main-tier-priority))] shadow-[0_0_6px_hsl(var(--main-tier-priority)/0.45)]",
  },
  default: {
    text: "text-foreground",
    border: "border-white/20",
    badge: "",
  },
} as const satisfies Record<
  MainHeroTier,
  { text: string; border: string; badge: string }
>;
