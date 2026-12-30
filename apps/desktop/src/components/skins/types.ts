import type { HeroGroups } from "@/lib/mods/hero-shuffle.types";
import type { LocalMod } from "@/types/mods";

export interface HeroListEntry {
  hero: string;
  /** Skins, sounds and extras together: everything listed under the hero. */
  modCount: number;
  /** Names of the skins that are on; empty for the default look. */
  wearing: string[];
  /** Null outside Shuffle; `count` is the size of its pool. The skin a launch rolled is a surprise for the game, so no name goes with it. */
  shuffle: { count: number; paused: boolean } | null;
  /** A change waits for the next match or for the game to close. */
  pending: boolean;
}

export interface HeroLibrary {
  /** Heroes with mods first, then the rest, by name. */
  entries: HeroListEntry[];
  /** Everything a launch can use, skins hidden by the NSFW setting included. */
  groups: HeroGroups;
  /** False for a mod the NSFW setting hides. */
  isVisible: (mod: LocalMod) => boolean;
  mods: LocalMod[];
  /** Mods taken off a hero's list. */
  removed: ReadonlySet<string>;
}
