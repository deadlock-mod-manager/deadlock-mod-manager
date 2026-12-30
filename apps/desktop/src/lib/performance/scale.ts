import type { PerfTier } from "@/types/generated/PerfTier";

/** No config is rated Lean, so the app shows four of the catalog's five tiers. */
export type ShownTier = Exclude<PerfTier, "lean">;

/** From lightest to heaviest cuts, each covering an equal share of 0 to 1. */
export const TIERS = [
  "pretty",
  "balanced",
  "sweaty",
  "potato",
] as const satisfies readonly ShownTier[];

/** A catalog may still rate a config Lean; it shows as the lighter neighbour. */
export const shownTier = (tier: PerfTier): ShownTier =>
  tier === "lean" ? "balanced" : tier;

const clamp = (score: number) => Math.min(1, Math.max(0, score));

/** The tier a cut score falls in, for configs without an author tier. */
export const tierForScore = (score: number): ShownTier =>
  TIERS[Math.max(0, Math.ceil(clamp(score) * TIERS.length) - 1)];

/** Width of the band around a tier's middle that its presets are placed in. */
const PRESET_BAND = 0.16;

/**
 * Where a curated preset ranks: inside its tier's band, placed within the band
 * by its cut score. The score only counts settings, so presets that set the
 * same keys to harsher values would otherwise share one spot.
 */
export const presetPosition = (tier: ShownTier, cutScore: number) =>
  (TIERS.indexOf(tier) + 0.5) / TIERS.length +
  (clamp(cutScore) - 0.5) * PRESET_BAND;
