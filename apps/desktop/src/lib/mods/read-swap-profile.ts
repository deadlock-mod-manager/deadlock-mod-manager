import type { SwapProfile } from "@/hooks/use-unattended-mod-swap";
import { createLogger } from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import { getProfileVpkSnapshot } from "@/lib/tauri-commands";

const logger = createLogger("swap-profile");

/** The active profile, with the manifest that lets variant mods go on silently. */
export const readSwapProfile = async (): Promise<SwapProfile> => {
  const state = usePersistedStore.getState();
  const folder = state.getActiveProfile()?.folderName ?? null;
  const manifest = await getProfileVpkSnapshot(folder)
    .then((snapshot) => snapshot.manifest)
    .catch((error) => {
      logger
        .withMetadata({ profileFolder: folder })
        .withError(error)
        .warn("Swapping skins without the profile manifest");
      return undefined;
    });
  return { id: state.activeProfileId, folder, manifest };
};
