import { DeadlockHeroes } from "@deadlock-mods/shared";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useIsHeroAvailable } from "@/hooks/use-player-stats";
import { groupModsByHero } from "@/lib/mods/hero-mods";
import { filterHiddenNSFWItems } from "@/lib/mods/nsfw-visibility";
import { useOverlayPicks } from "@/lib/squads/hot-swap";
import { heroesByTier, heroTier } from "@/lib/squads/main-priorities";
import { getSquadsOverlayStatus } from "@/lib/squads/next-match-commands";
import {
  loadedLook,
  type WardrobeMode,
  wardrobeHeroes,
  wardrobeHeroState,
} from "@/lib/squads/wardrobe";
import { usePersistedStore } from "@/lib/store";

/** How often the open wardrobe asks whether the game has loaded a pick. */
const LOADED_POLL_MS = 5_000;

const NO_HIDDEN: ReadonlySet<string> = new Set();

/** The heroes the Wardrobe lists, their skins in the library, and what each hero has picked. */
export const useWardrobeCatalog = (
  mode: WardrobeMode,
  requestedHero: string | null,
) => {
  const localMods = usePersistedStore((state) => state.localMods);
  const hideNSFW = usePersistedStore((state) => state.nsfwSettings.hideNSFW);
  const hiddenHeroMods = usePersistedStore((state) => state.hiddenHeroMods);
  const profileId = usePersistedStore((state) => state.activeProfileId);
  const ownSkinPicks = usePersistedStore((state) => state.ownSkinPicks);
  const mainHeroes = usePersistedStore((state) => state.mainHeroes);
  const mainPriorities = usePersistedStore((state) => state.mainPriorities);
  const overlayPicks = useOverlayPicks((state) => state.picks);
  const isHeroAvailable = useIsHeroAvailable();

  // The next-match engine's grouping, so "Now" still sees a worn skin the
  // lists hide; hidden skins are only left out of what is drawn.
  const groups = useMemo(
    () =>
      groupModsByHero(localMods, { includeExtras: false, hidden: NO_HIDDEN }),
    [localMods],
  );
  const visible = useMemo(
    () =>
      new Set(
        (filterHiddenNSFWItems(localMods, hideNSFW) ?? [])
          .filter((mod) => !hiddenHeroMods[mod.remoteId])
          .map((mod) => mod.remoteId),
      ),
    [localMods, hideNSFW, hiddenHeroMods],
  );
  const heroes = useMemo(
    () =>
      wardrobeHeroes(
        Object.values(DeadlockHeroes).filter(isHeroAvailable),
        new Map(
          [...groups]
            .map(([hero, group]): [string, number] => [
              hero,
              group.skins.filter((mod) => visible.has(mod.remoteId)).length,
            ])
            .filter(([, count]) => count > 0),
        ),
        requestedHero,
      ),
    [groups, visible, isHeroAvailable, requestedHero],
  );
  const overlay = useQuery({
    queryKey: ["squads-overlay-status"],
    queryFn: getSquadsOverlayStatus,
    enabled: mode === "nextMatch",
    refetchInterval: LOADED_POLL_MS,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });
  const loaded = useMemo(
    () => (mode === "nextMatch" ? (overlay.data?.loadedByGame ?? []) : []),
    [mode, overlay.data],
  );
  const picks = useMemo(
    () =>
      new Map(
        ownSkinPicks
          .filter((pick) => pick.profileId === profileId)
          .map((pick) => [pick.heroKey, pick.remoteId]),
      ),
    [ownSkinPicks, profileId],
  );
  const pickedHeroes = useMemo(
    () =>
      new Set(
        [...picks].flatMap(([hero, remoteId]) => {
          const group = groups.get(hero);
          const ids = group?.skins.map((mod) => mod.remoteId) ?? [];
          const installed = group?.activeSkins.map((mod) => mod.remoteId);
          return wardrobeHeroState(
            ids,
            installed ?? [],
            undefined,
            remoteId,
            loadedLook(hero, remoteId, loaded, overlayPicks),
          ).pending
            ? [hero]
            : [];
        }),
      ),
    [picks, groups, loaded, overlayPicks],
  );
  const mains = useMemo(
    () =>
      heroesByTier(mainHeroes, mainPriorities)
        .filter((main) => heroes.some((entry) => entry.hero === main))
        .map((main) => ({ hero: main, tier: heroTier(mainPriorities, main) })),
    [mainHeroes, mainPriorities, heroes],
  );

  return {
    profileId,
    groups,
    visible,
    heroes,
    mains,
    picks,
    pickedHeroes,
    loaded,
    overlayPicks,
  };
};
