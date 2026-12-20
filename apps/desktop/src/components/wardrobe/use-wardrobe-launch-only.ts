import { useQuery } from "@tanstack/react-query";
import { createLogger } from "@/lib/logger";
import { pickLaunchOnly } from "@/lib/squads/hot-swap";
import type { OwnSkinSource } from "@/lib/squads/wardrobe";
import { usePersistedStore } from "@/lib/store";

const logger = createLogger("wardrobe-launch-only");

/**
 * What the hero's next-match pick leaves until the game restarts. `launch` is
 * every skin installed for the hero, the set a swap hides. Runs only while the
 * game shows a DMM profile (`sources` is a map) and the hero has a pick.
 */
export const useWardrobeLaunchOnly = ({
  enabled,
  profileId,
  hero,
  pick,
  launch,
  sources,
}: {
  enabled: boolean;
  profileId: string | null;
  hero: string | null;
  pick: string | null | undefined;
  launch: readonly string[];
  sources: ReadonlyMap<string, OwnSkinSource> | null | undefined;
}) => {
  const nativeCards = usePersistedStore((state) => state.squadsNativeCards);
  return useQuery({
    queryKey: [
      "wardrobe-launch-only",
      profileId,
      hero,
      pick,
      launch,
      nativeCards,
    ],
    queryFn: async () => {
      if (hero === null || pick === undefined) return null;
      try {
        return await pickLaunchOnly(hero, pick, launch, nativeCards);
      } catch (error) {
        logger
          .withError(error)
          .warn("Could not check what a pick leaves until restart");
        throw error;
      }
    },
    enabled: enabled && hero !== null && pick !== undefined && !!sources,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });
};
