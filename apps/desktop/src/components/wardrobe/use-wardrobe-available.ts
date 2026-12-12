import { useExperimentalFeature } from "@/hooks/use-experimental-feature";
import { useFeatureEnabled } from "@/hooks/use-feature-enabled";
import { nextMatchSkinsOn } from "@/lib/next-match-skins";
import { usePersistedStore } from "@/lib/store";

/** Keep the controls reachable if the player hides Hero Skins after opting in. */
export const useWardrobeAvailable = () => {
  const skins = useFeatureEnabled("skins");
  const squads = useExperimentalFeature("squads");
  const enabled = usePersistedStore(nextMatchSkinsOn);
  return skins || squads || enabled;
};
