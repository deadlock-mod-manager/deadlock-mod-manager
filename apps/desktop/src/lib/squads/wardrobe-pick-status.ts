import type { HotSwapStatus } from "./hot-swap";
import { type PickStatus, pickStatus, type WardrobeMode } from "./wardrobe";

type WardrobePickStatusInput = {
  mode: WardrobeMode;
  hero: string;
  /** A pick for this hero is being saved. */
  applying: boolean;
  /** How the last pick made with the game closed went. */
  putOn: { hero: string; status: PickStatus } | null;
  /** The hero's pick is saved but not on yet. */
  pending: boolean;
  /** The game has loaded the hero's pick. */
  live: boolean;
  hotSwapStatus: HotSwapStatus | null;
};

/** What the Wardrobe says about the picked hero's skin, if anything. */
export const wardrobePickStatus = ({
  mode,
  hero,
  applying,
  putOn,
  pending,
  live,
  hotSwapStatus,
}: WardrobePickStatusInput): PickStatus | null => {
  if (mode === "now") {
    if (applying) return { kind: "applying" };
    return putOn?.hero === hero ? putOn.status : null;
  }
  if (pending) return pickStatus(hero, hotSwapStatus, applying);
  return live ? { kind: "live" } : null;
};
