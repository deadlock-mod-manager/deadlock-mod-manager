import type { LoadoutMod } from "@deadlock-mods/shared";
import { invoke } from "@tauri-apps/api/core";
import { useCallback } from "react";
import useInstallWithCollection, {
  type InstallWithCollectionOptions,
} from "@/hooks/use-install-with-collection";
import type { InstallAnalyticsOptions } from "@/lib/analytics/install";
import { createLogger } from "@/lib/logger";
import {
  applyDownloadTimeSelection,
  disabledVpkSelection,
  friendFileSelection,
  previousInstallSelection,
  requiresFileSelection,
} from "@/lib/mods/mod-variants";
import { readModFileTree } from "@/lib/mods/read-mod-file-tree";
import { usePersistedStore } from "@/lib/store";
import { type LocalMod, type ModFileTree, ModStatus } from "@/types/mods";
import type {
  ProfileId,
  ProfileVpkSnapshot,
  VpkManifest,
} from "@/types/profiles";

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
  Pick<InstallWithCollectionOptions, "deferVpkSync">;

/** A friend's skin: the user's own pick from the squad page, then the archives and VPKs the friend shared. */
type FriendFileChoice = Pick<LoadoutMod, "selectedFiles" | "selectedVpks"> & {
  chosen?: ModFileTree;
};

/**
 * The file tree to install a mod with, or null when installing it would need
 * the user to pick files. It reuses the earlier choices a normal install does.
 * Old downloads have no stored tree, so theirs is read from disk. A friend's
 * skin never guesses from the download: without a recorded pick, a choice
 * between several VPKs is left to the user. `chosen` is the user's own pick of
 * files for one of their skins, made in the Wardrobe.
 */
export const silentFileTree = async (
  mod: LocalMod,
  manifest?: VpkManifest,
  friend?: FriendFileChoice,
  chosen?: ModFileTree,
): Promise<ModFileTree | null> => {
  if (friend) {
    const picked = previousInstallSelection(mod, manifest) ?? friend.chosen;
    if (picked) return picked;
    const tree = mod.installedFileTree ?? (await readModFileTree(mod));
    return requiresFileSelection(tree) || friend.selectedFiles?.length
      ? friendFileSelection(tree, friend)
      : tree;
  }
  if (mod.installedFileTree) {
    if (!requiresFileSelection(mod.installedFileTree)) {
      return mod.installedFileTree;
    }
    return (
      previousInstallSelection(mod, manifest) ??
      chosen ??
      applyDownloadTimeSelection(mod, mod.installedFileTree)
    );
  }
  const tree = await readModFileTree(mod);
  return tree.has_multiple_files
    ? (chosen ?? applyDownloadTimeSelection(mod, tree))
    : tree;
};

/**
 * The one way squad skins resolve their files, for the next-match overlay and
 * for the install at game close alike: `silentFileTree`, or for a download
 * whose files cannot be read (its archives were cleaned up), the VPKs its
 * profile entry kept disabled. Null when neither selects a file.
 */
export const silentFileTreeOrDisabled = async (
  mod: LocalMod,
  snapshot: Pick<ProfileVpkSnapshot, "manifest" | "files"> | undefined,
  friend?: FriendFileChoice,
  chosen?: ModFileTree,
): Promise<ModFileTree | null> => {
  const read = await silentFileTree(
    mod,
    snapshot?.manifest,
    friend,
    chosen,
  ).catch(() => undefined);
  // Null means a choice between files that could be read.
  const tree =
    read === null || (read && read.files.length > 0) || !snapshot
      ? read
      : (disabledVpkSelection(mod.remoteId, snapshot) ?? read);
  // No selected file would put on every VPK, which no silent install guesses.
  return tree?.files.some((file) => file.is_selected) ? tree : null;
};

/** Installed mods outside `active` that need one of its members to work. */
export const dependentsOf = (
  active: readonly LocalMod[],
  mods: readonly LocalMod[],
): LocalMod[] => {
  const ids = new Set(active.map((mod) => mod.remoteId));
  return mods.filter(
    (mod) =>
      mod.status === ModStatus.Installed &&
      !ids.has(mod.remoteId) &&
      (mod.dependencies ?? []).some(
        (dependency) =>
          dependency.level !== "recommended" &&
          !dependency.mustBeDisabled &&
          !!dependency.remoteId &&
          ids.has(dependency.remoteId),
      ),
  );
};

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
        state.setModStatus(mod.remoteId, ModStatus.Downloaded);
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
          onStart: (m) => state.setModStatus(m.remoteId, ModStatus.Installing),
          onComplete: (m, installed) => {
            state.setModStatus(m.remoteId, ModStatus.Installed);
            state.setInstalledVpks(
              m.remoteId,
              installed.installed_vpks,
              installed.file_tree,
            );
            state.setModEnabledInProfile(profile.id, m.remoteId, true);
          },
          onCancel: (m) => state.setModStatus(m.remoteId, ModStatus.Downloaded),
          onError: (m, error) => {
            state.setModStatus(m.remoteId, ModStatus.Downloaded);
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
