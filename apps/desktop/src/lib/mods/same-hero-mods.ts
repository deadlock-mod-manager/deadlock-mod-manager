import { resolveLocalModHero } from "@/lib/mods/hero-resolution";
import { usePersistedStore } from "@/lib/store";
import { type LocalMod, ModStatus } from "@/types/mods";

/**
 * The hero's other active mods, for an install to ask about when they share any
 * file. Undefined with the hero conflict warning off: only mods replacing the
 * same model are asked about then.
 */
export const activeSameHeroMods = (mod: LocalMod): string[] | undefined => {
  const { localMods, settings } = usePersistedStore.getState();
  const { hero } = resolveLocalModHero(mod);
  const warns = settings["hero-conflict-warning"]?.enabled ?? true;
  if (!hero || !warns) return undefined;
  return localMods
    .filter(
      (other) =>
        other.remoteId !== mod.remoteId &&
        other.status === ModStatus.Installed &&
        resolveLocalModHero(other).hero === hero,
    )
    .map((other) => other.remoteId);
};
