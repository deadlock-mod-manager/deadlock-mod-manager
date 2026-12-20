export interface HeroListEntry {
  hero: string;
  /** Skins, sounds and extras together: everything listed under the hero. */
  modCount: number;
  /** Names of the installed skins; empty while the hero wears the default. */
  wearing: string[];
  /** The skin is rolled on launch, so the tile names no skin. */
  randomized: boolean;
  conflicted: boolean;
  pending?: boolean;
}
