import { invoke } from "@tauri-apps/api/core";
import { useCallback } from "react";
import useInstallWithCollection, {
  type InstallWithCollectionOptions,
} from "@/hooks/use-install-with-collection";
import type { InstallAnalyticsOptions } from "@/lib/analytics/install";
import { createLogger } from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import { type LocalMod, type ModFileTree, ModStatus } from "@/types/mods";
import type { ProfileId, VpkManifest } from "@/types/profiles";

const logger = createLogger("unattended-mod-swap");

/** The profile a swap started on; it never touches another one. */
export type SwapProfile = {
  id: ProfileId;
  folder: string | null;
  manifest?: VpkManifest;
};

export type SwapAnalytics = Required<
  Pick<
    InstallAnalyticsOptions,
    "analyticsEntryPoint" | "analyticsOperationKind"
  >
>;

type SwapOptions = SwapAnalytics &
  Pick<InstallWithCollectionOptions, "deferVpkSync" | "keepBothWith">;

/**
 * Takes mods off and puts them on in one profile while nobody is watching, as
 * the launch randomizer and squad skins do: uninstalls leave the download in
 * place, and an install that would need a prompt is cancelled instead. With
 * `refuseIfGameRunning`, an install the game guard blocks also fails instead of
 * offering the override.
 */
export const useUnattendedModSwap = ({
  refuseIfGameRunning = false,
}: { refuseIfGameRunning?: boolean } = {}) => {
  const { install } = useInstallWithCollection();

  const uninstallMod = useCallback(
    async (mod: LocalMod, profile: SwapProfile) => {
      const state = usePersistedStore.getState();
      try {
        await invoke("uninstall_mod", {
          modId: mod.remoteId,
          vpks: mod.installedVpks ?? [],
          profileFolder: profile.folder,
        });
        state.setModStatus(mod.remoteId, ModStatus.Downloaded, profile.id);
        state.setModEnabledInProfile(profile.id, mod.remoteId, false);
        return true;
      } catch (error) {
        logger
          .withMetadata({ modId: mod.remoteId })
          .withError(error)
          .error("Failed to take off a mod unattended");
        return false;
      }
    },
    [],
  );

  const installMod = useCallback(
    async (
      mod: LocalMod,
      fileTree: ModFileTree,
      options: SwapOptions,
      profile: SwapProfile,
    ) => {
      const state = usePersistedStore.getState();
      // A retry can put back a mod a swap just took off, so the caller's copy
      // still reads as installed; install the store's current copy.
      const current =
        state.localMods.find((local) => local.remoteId === mod.remoteId) ?? mod;
      const result = await install(
        current,
        {
          ...options,
          unattended: true,
          refuseIfGameRunning,
          onStart: (m) =>
            state.setModStatus(m.remoteId, ModStatus.Installing, profile.id),
          onComplete: (m, installed) => {
            state.setModStatus(m.remoteId, ModStatus.Installed, profile.id);
            state.setInstalledVpks(
              m.remoteId,
              installed.installed_vpks,
              installed.file_tree,
              profile.id,
            );
            state.setModEnabledInProfile(profile.id, m.remoteId, true);
          },
          onCancel: (m) =>
            state.setModStatus(m.remoteId, ModStatus.Downloaded, profile.id),
          onError: (m, error) => {
            state.setModStatus(m.remoteId, ModStatus.Downloaded, profile.id);
            logger
              .withMetadata({ modId: m.remoteId })
              .withError(error)
              .error("Failed to put on a mod unattended");
          },
        },
        fileTree,
      );
      return result !== null;
    },
    [install, refuseIfGameRunning],
  );

  return { uninstallMod, installMod };
};
