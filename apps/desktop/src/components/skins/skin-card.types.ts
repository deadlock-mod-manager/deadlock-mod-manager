import type { ReactNode } from "react";
import type { ShuffleBlock } from "@/lib/mods/hero-shuffle.types";

export interface SkinCardState {
  /** Wearing skins, or ticking the ones Shuffle can pick. */
  mode: "wear" | "shuffle";
  isEquipped: boolean;
  inShuffle: boolean;
  /** Why the skin can't be ticked, or null. */
  block: ShuffleBlock | null;
  /** Ticks are kept, but nothing shuffles for now. */
  paused?: boolean;
  /** A change is running, so the card can't be used. */
  disabled: boolean;
}

export interface SkinCardActions {
  /** Turns the skin on or off, or ticks it in or out of Shuffle. */
  onActivate: () => void;
  /** Opens the 3D preview on this skin. */
  onView?: () => void;
  /** The 3D preview shows this skin. */
  isViewed?: boolean;
  /** Replaces the equipped badge; null shows none. */
  badge?: ReactNode;
}
