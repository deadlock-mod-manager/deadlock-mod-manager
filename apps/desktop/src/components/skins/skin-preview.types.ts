import type { PickTiming } from "@/lib/squads/wardrobe";

/**
 * How the skin in the 3D preview relates to what the hero wears. In Shuffle
 * what is on stays a surprise, so it only says whether the skin can come up.
 */
export type SkinPreviewStatus =
  | PickTiming
  | "equipped"
  | "notEquipped"
  | "inShuffle"
  | "notInShuffle";
