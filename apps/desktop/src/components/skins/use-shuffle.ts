import { useShallow } from "zustand/react/shallow";
import { useRestoreOwnSkins } from "@/hooks/use-restore-own-skins";
import type { ShuffleSelection } from "@/lib/mods/hero-shuffle.types";
import { useOwnSkinsProgress } from "@/lib/mods/own-skins-progress";
import { usePersistedStore } from "@/lib/store";

/** What is set up for Shuffle, and a way to change it that puts the user's own skins back where it stops. */
export const useShuffle = () => {
  const selection = usePersistedStore(
    useShallow(
      (state): ShuffleSelection => ({
        skinRandomizerEnabled: state.skinRandomizerEnabled,
        shuffleHeroes: state.shuffleHeroes,
        randomizerSkins: state.randomizerSkins,
        randomizerDefaultHeroes: state.randomizerDefaultHeroes,
      }),
    ),
  );
  const setShuffleSelection = usePersistedStore(
    (state) => state.setShuffleSelection,
  );
  const markFeatureUsed = usePersistedStore((state) => state.markFeatureUsed);
  const restoreOwnSkins = useRestoreOwnSkins();
  const progress = useOwnSkinsProgress((state) => state.progress);

  return {
    selection,
    progress,
    change: (next: ShuffleSelection) => {
      setShuffleSelection(next);
      markFeatureUsed("skin-randomizer");
      void restoreOwnSkins();
    },
  };
};
