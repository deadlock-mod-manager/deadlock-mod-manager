import { useQuery } from "@tanstack/react-query";
import { pickLaunchOnly } from "@/lib/squads/hot-swap";
import type { OwnSkinSource } from "@/lib/squads/wardrobe";
import { usePersistedStore } from "@/lib/store";

/**
 * What the hero's next-match pick leaves until the game restarts. Runs only
 * while the game shows a DMM profile (`sources` is a map) and the hero has a pick.
 */
export const useWardrobeLaunchOnly = ({
  enabled,
  profileId,
  hero,
  pick,
  skinIds,
  sources,
}: {
  enabled: boolean;
  profileId: string | null;
  hero: string | null;
  pick: string | null | undefined;
  skinIds: readonly string[];
  sources: ReadonlyMap<string, OwnSkinSource> | null | undefined;
}) => {
  const nativeCards = usePersistedStore((state) => state.squadsNativeCards);
  const launch = skinIds.filter((id) => sources?.get(id)?.source === "mounted");
  return useQuery({
    queryKey: [
      "wardrobe-launch-only",
      profileId,
      hero,
      pick,
      launch,
      nativeCards,
    ],
    queryFn: () =>
      hero === null || pick === undefined
        ? null
        : pickLaunchOnly(hero, pick, launch, nativeCards),
    enabled: enabled && hero !== null && pick !== undefined && !!sources,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });
};
