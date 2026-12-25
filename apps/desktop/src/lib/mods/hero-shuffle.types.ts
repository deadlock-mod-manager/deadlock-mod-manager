import type { HeroModGroup } from "@/lib/mods/hero-mods";
import type { State } from "@/lib/store";
import type { LocalMod } from "@/types/mods";

/** Everything the user set up for Shuffle, so it can be changed and undone as one. */
export type ShuffleSelection = Pick<
  State,
  | "skinRandomizerEnabled"
  | "shuffleHeroes"
  | "randomizerSkins"
  | "randomizerDefaultHeroes"
>;

/** Why a skin can't go on at launch without asking. */
export type ShuffleBlock = "chooseVersion" | "criticalPaths";

export type HeroGroups = ReadonlyMap<string, HeroModGroup<LocalMod>>;
