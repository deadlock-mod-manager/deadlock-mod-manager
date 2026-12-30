import { useGameRunning } from "@/hooks/use-mod-health";
import { heroesToRestore } from "@/lib/mods/own-skins";
import { usePersistedStore } from "@/lib/store";

/** True while the game keeps the user's own skins from coming back, for one hero or for any. */
export const useOwnSkinsWaiting = (hero?: string): boolean => {
  const gameRunning = useGameRunning();
  return usePersistedStore((state) => {
    if (!gameRunning) return false;
    const heroes = heroesToRestore(state);
    return hero === undefined ? heroes.length > 0 : heroes.includes(hero);
  });
};
