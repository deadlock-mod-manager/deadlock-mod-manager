import { invokeGuarded } from "@/lib/game-guard";
import { usePersistedStore } from "@/lib/store";
import { findLocalMod } from "@/lib/store/selectors";

/**
 * Removes what a failed download left on disk, which would make the next
 * attempt fail in the same place. A mod with files in the game failed to
 * update, and clearing it would take the working version too, so it is left.
 */
export const clearFailedDownload = async (
  modId: string,
  profileFolder: string | null,
): Promise<void> => {
  const mod = findLocalMod(usePersistedStore.getState().localMods, modId);
  if ((mod?.installedVpks?.length ?? 0) > 0) return;
  await invokeGuarded("purge_mod", { modId, vpks: [], profileFolder });
};
