import type { HeroModGroup } from "@/lib/mods/hero-mods";
import type {
  ShuffleBlock,
  ShuffleSelection,
} from "@/lib/mods/hero-shuffle.types";
import {
  applyDownloadTimeSelection,
  requiresFileSelection,
} from "@/lib/mods/mod-variants";
import type { LocalMod } from "@/types/mods";

/** Below this there is nothing to choose between, so the hero is left alone. */
export const RANDOMIZER_MIN_POOL = 2;

/** A pool entry: a skin, or null for the hero's default look. */
export type RandomizerOutcome<T> = T | null;

type RandomizableMod = Pick<
  LocalMod,
  | "usesCriticalPaths"
  | "installedFileTree"
  | "installedVpks"
  | "downloads"
  | "selectedDownloads"
  | "activeVariantArchive"
  | "chosenVpks"
>;

/**
 * Why a mod can't be put on at launch without asking, or null when it can. A
 * mod that still needs its variant picked, or that writes to critical paths,
 * needs a dialog, and nobody is looking at the app while the game starts.
 */
export const shuffleBlock = (mod: RandomizableMod): ShuffleBlock | null => {
  if (mod.usesCriticalPaths) {
    return "criticalPaths";
  }
  // Without a stored tree the launch looks at the files itself and skips the
  // mod if it turns out to need a pick. With one, these are the choices the
  // installer reuses without asking.
  return !mod.installedFileTree ||
    !requiresFileSelection(mod.installedFileTree) ||
    (mod.installedVpks?.length ?? 0) > 0 ||
    applyDownloadTimeSelection(mod, mod.installedFileTree) !== null
    ? null
    : "chooseVersion";
};

export const canRandomizeMod = (mod: RandomizableMod): boolean =>
  shuffleBlock(mod) === null;

/** Everything a hero can end up wearing on the next launch. */
export function randomizerPool<
  T extends RandomizableMod & { remoteId: string },
>(
  hero: string,
  group: HeroModGroup<T>,
  selection: Pick<
    ShuffleSelection,
    "randomizerSkins" | "randomizerDefaultHeroes"
  >,
): RandomizerOutcome<T>[] {
  const skins = group.skins.filter(
    (skin) => selection.randomizerSkins[skin.remoteId] && canRandomizeMod(skin),
  );
  return selection.randomizerDefaultHeroes[hero] ? [null, ...skins] : skins;
}

export const isRandomizedPool = (pool: readonly unknown[]): boolean =>
  pool.length >= RANDOMIZER_MIN_POOL;

/**
 * What is on right now, as a pool outcome: the one installed mod, or null for
 * nothing (a hero's default look). Undefined when several are installed, since
 * that matches no single outcome.
 */
export function currentOutcome<T extends { remoteId: string }>(
  active: readonly T[],
): RandomizerOutcome<T> | undefined {
  if (active.length > 1) {
    return undefined;
  }
  return active[0] ?? null;
}

const sameOutcome = <T extends { remoteId: string }>(
  a: RandomizerOutcome<T>,
  b: RandomizerOutcome<T>,
) => (a === null || b === null ? a === b : a.remoteId === b.remoteId);

/**
 * Rolls one outcome from the pool. What the hero wore last time is left out,
 * so no two launches in a row land on the same look.
 */
export function pickRandomOutcome<T extends { remoteId: string }>(
  pool: readonly RandomizerOutcome<T>[],
  previous?: RandomizerOutcome<T>,
  random: () => number = Math.random,
): RandomizerOutcome<T> {
  const fresh =
    previous === undefined
      ? pool
      : pool.filter((outcome) => !sameOutcome(outcome, previous));
  const candidates = fresh.length > 0 ? fresh : pool;
  const index = Math.min(
    Math.floor(random() * candidates.length),
    candidates.length - 1,
  );
  return candidates[index] ?? null;
}
