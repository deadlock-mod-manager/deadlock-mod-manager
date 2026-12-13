import { normalizeHero } from "@deadlock-mods/shared";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { groupModsByHero } from "@/lib/mods/hero-mods";
import { filterHiddenNSFWItems } from "@/lib/mods/nsfw-visibility";
import { useOverlayPicks } from "@/lib/squads/hot-swap";
import { getSquadsOverlayStatus } from "@/lib/squads/next-match-commands";
import { useSkinBench } from "@/lib/squads/skin-bench";
import { type WardrobeMode, wardrobeHeroLook } from "@/lib/squads/wardrobe";
import { usePersistedStore } from "@/lib/store";

/** How often a live picker asks whether the game has loaded a pick. */
const LOADED_POLL_MS = 5_000;

const NO_HIDDEN: ReadonlySet<string> = new Set();

/** Hidden skins can still be worn, so filter the visible cards separately. */
export const useWardrobeCatalog = (mode: WardrobeMode | null) => {
  const localMods = usePersistedStore((state) => state.localMods);
  const hideNSFW = usePersistedStore((state) => state.nsfwSettings.hideNSFW);
  const hiddenHeroMods = usePersistedStore((state) => state.hiddenHeroMods);
  const profileId = usePersistedStore((state) => state.activeProfileId);
  const ownSkinPicks = usePersistedStore((state) => state.ownSkinPicks);
  const overlayPicks = useOverlayPicks((state) => state.picks);
  const bench = useSkinBench((state) => state.bench);
  // The bench's build only goes into the next map, over the user's pick.
  const benchHero = mode === "nextMatch" ? normalizeHero(bench?.hero) : null;

  const groups = useMemo(
    () =>
      mode === null
        ? null
        : groupModsByHero(localMods, {
            includeExtras: false,
            hidden: NO_HIDDEN,
          }),
    [localMods, mode],
  );
  const visible = useMemo(
    () =>
      new Set(
        (filterHiddenNSFWItems(mode ? localMods : [], hideNSFW) ?? [])
          .filter((mod) => !hiddenHeroMods[mod.remoteId])
          .map((mod) => mod.remoteId),
      ),
    [mode, localMods, hideNSFW, hiddenHeroMods],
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
        [...picks.keys(), ...(benchHero ? [benchHero] : [])].filter((hero) => {
          const group = groups?.get(hero);
          return wardrobeHeroLook({
            hero,
            skinIds: group?.skins.map((mod) => mod.remoteId) ?? [],
            installedIds: group?.activeSkins.map((mod) => mod.remoteId) ?? [],
            sources: undefined,
            pick: picks.get(hero),
            benchRuns: hero === benchHero,
            loaded,
            shown: overlayPicks,
          }).pending;
        }),
      ),
    [picks, groups, loaded, overlayPicks, benchHero],
  );
  return {
    profileId,
    groups,
    visible,
    picks,
    pickedHeroes,
    loaded,
    overlayPicks,
    bench,
    benchHero,
  };
};
