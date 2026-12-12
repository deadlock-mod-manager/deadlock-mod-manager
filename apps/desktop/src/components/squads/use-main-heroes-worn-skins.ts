import { useMemo } from "react";
import { groupModsByHero } from "@/lib/mods/hero-mods";
import { nextMatchSkinsOn } from "@/lib/squads/active-sync-server";
import type { WardrobeSkin } from "@/lib/squads/wardrobe";
import { usePersistedStore } from "@/lib/store";

const NO_HIDDEN: ReadonlySet<string> = new Set();

/**
 * The skin each hero wears, as the published loadout reads it: a pick made in
 * game while the next-match option is on, else the first installed skin. Null
 * is the default look.
 */
export const useMainHeroesWornSkins = (): ReadonlyMap<
  string,
  WardrobeSkin | null
> => {
  const localMods = usePersistedStore((state) => state.localMods);
  const ownSkinPicks = usePersistedStore((state) => state.ownSkinPicks);
  const profileId = usePersistedStore((state) => state.activeProfileId);
  const picksApply = usePersistedStore(nextMatchSkinsOn);

  return useMemo(() => {
    const worn = new Map<string, WardrobeSkin | null>();
    for (const [hero, group] of groupModsByHero(localMods, {
      includeExtras: false,
      hidden: NO_HIDDEN,
    })) {
      worn.set(hero, group.activeSkins[0] ?? null);
    }
    if (!picksApply) return worn;
    for (const pick of ownSkinPicks) {
      if (pick.profileId !== profileId) continue;
      worn.set(
        pick.heroKey,
        pick.remoteId === null
          ? null
          : (localMods.find((mod) => mod.remoteId === pick.remoteId) ?? null),
      );
    }
    return worn;
  }, [localMods, ownSkinPicks, profileId, picksApply]);
};
