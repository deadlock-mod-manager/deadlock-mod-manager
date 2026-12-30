import { useState } from "react";
import { useModelConflictInstall } from "@/hooks/use-model-conflict-install";
import { createLogger } from "@/lib/logger";
import {
  applyDownloadTimeSelection,
  previousInstallSelection,
  requiresFileSelection,
} from "@/lib/mods/mod-variants";
import { trackInstallOptions } from "@/lib/analytics";
import { readModFileTree } from "@/lib/mods/read-mod-file-tree";
import type { InstallAnalyticsOptions } from "@/lib/analytics/install";
import { getErrorMessage } from "@/lib/errors";
import { syncInstalledVpksFromManifest } from "@/lib/mods/sync-installed-vpks";
import { getProfileVpkSnapshot } from "@/lib/tauri-commands";
import type { KeptChoices } from "@/types/generated/KeptChoices";
import { type ErrorKind, isTauriError } from "@/types/tauri";
import { usePersistedStore } from "@/lib/store";
import type {
  InstallableMod,
  LocalMod,
  LocalModWithFiles,
  ModFileTree,
} from "@/types/mods";
import { ModStatus } from "@/types/mods";
import { invokeGuarded } from "@/lib/game-guard";

const logger = createLogger("install-with-collection");

export type InstallWithCollectionOptions = InstallAnalyticsOptions & {
  onFileTreeAnalyzed?: (mod: LocalMod, fileTree: ModFileTree) => void;
  /** Cancel instead of opening the file selector, for batch installs. */
  skipFileSelection?: boolean;
  /**
   * Called when a selection the user wasn't asked about can't be used, just
   * before the file selector opens on it. Without it, the install fails.
   */
  onSelectionRefused?: (mod: LocalMod, error: ErrorKind) => void;
  /** Restore only combinations from the diagnostic session's original setup. */
  bisectOriginalEnabled?: string[];
  /** Mods to ask about when they share any file with this one, not only a model. */
  sameHeroMods?: string[];
  /** Mods the user already chose to keep on together with this one. */
  keepBothWith?: string[];
  /**
   * Nobody is watching, as during a launch: cancel instead of asking about a
   * missing requirement or a model conflict.
   */
  unattended?: boolean;
  /**
   * Skip the per-install manifest read; the caller syncs once afterwards.
   * Uninstall reads the manifest itself, so the stale names in between are safe.
   */
  deferVpkSync?: boolean;
  /** Fail instead of offering the game guard override while the game runs. */
  refuseIfGameRunning?: boolean;
  /** What purging the mod returned, when this install reinstalls it. */
  keptChoices?: KeptChoices | null;
};

export type InstallWithCollectionFunction = (
  mod: LocalMod,
  options: InstallWithCollectionOptions,
  preselectedFileTree?: ModFileTree,
) => Promise<InstallableMod | null>;

export type UseInstallWithCollectionReturn = {
  install: InstallWithCollectionFunction;
  isAnalyzing: boolean;
  currentFileTree: ModFileTree | null;
  showFileSelector: boolean;
  setShowFileSelector: (show: boolean) => void;
  confirmInstallation: (fileTree: ModFileTree) => Promise<void>;
  cancelInstallation: () => void;
  currentMod: LocalMod | null;
  currentOptions: InstallWithCollectionOptions | null;
};

const useInstallWithCollection = (): UseInstallWithCollectionReturn => {
  const { mutateAsync: installWithConflictResolution } =
    useModelConflictInstall();
  const getActiveProfile = usePersistedStore((state) => state.getActiveProfile);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [currentFileTree, setCurrentFileTree] = useState<ModFileTree | null>(
    null,
  );
  const [showFileSelector, setShowFileSelector] = useState(false);
  const [currentMod, setCurrentMod] = useState<LocalMod | null>(null);
  const [currentOptions, setCurrentOptions] =
    useState<InstallWithCollectionOptions | null>(null);

  const openFileSelector = (
    mod: LocalMod,
    options: InstallWithCollectionOptions,
    fileTree: ModFileTree,
  ) => {
    setCurrentMod(mod);
    setCurrentOptions(options);
    setCurrentFileTree(fileTree);
    setShowFileSelector(true);
    setIsAnalyzing(false);
  };

  const performInstallation = async (
    mod: LocalMod,
    options: InstallWithCollectionOptions,
    fileTree?: ModFileTree,
    selectedAutomatically = false,
  ): Promise<InstallableMod | null> => {
    try {
      logger
        .withMetadata({
          modId: mod.remoteId,
          hasFileTree: !!fileTree,
          selectedFiles: fileTree?.files.filter((f) => f.is_selected).length,
        })
        .info("Performing installation");

      const activeProfile = getActiveProfile();
      const profileFolder = activeProfile?.folderName ?? null;

      // If file tree is provided and mod was downloaded with multiple files,
      // we need to copy selected VPKs from archive first. Loose parts of a
      // custom mod name no archive; they are already parked in the addons.
      if (
        fileTree?.has_multiple_files &&
        fileTree.files.some((file) => file.archive_name)
      ) {
        logger
          .withMetadata({
            modId: mod.remoteId,
            selectedFiles: fileTree.files.filter((f) => f.is_selected).length,
          })
          .info("Copying selected VPKs from archive");

        await invokeGuarded(
          "copy_selected_vpks_from_archive",
          {
            modId: mod.remoteId,
            fileTree,
            profileFolder,
            isMap: mod.isMap,
          },
          { refuseIfGameRunning: options.refuseIfGameRunning },
        );
      }

      const modData: LocalModWithFiles = {
        ...mod,
        file_tree: fileTree,
      };

      const result = await installWithConflictResolution({
        mod: modData,
        profileFolder,
        bisectOriginalEnabled: options.bisectOriginalEnabled,
        sameHeroMods: options.sameHeroMods,
        keepBothWith: options.keepBothWith,
        unattended: options.unattended,
        refuseIfGameRunning: options.refuseIfGameRunning,
        keptChoices: options.keptChoices,
      });
      if (!result) {
        options.onCancel?.(mod, "modelConflict");
        return null;
      }
      if (!options.deferVpkSync) {
        await syncInstalledVpksFromManifest(profileFolder);
      }

      options.onComplete(mod, result);
      return result;
    } catch (error) {
      logger
        .withMetadata({ modId: mod.remoteId })
        .withError(error)
        .error("Installation failed");

      if (
        selectedAutomatically &&
        fileTree &&
        options.onSelectionRefused &&
        isTauriError(error) &&
        error.kind === "modInvalid"
      ) {
        options.onSelectionRefused(mod, error);
        openFileSelector(mod, options, fileTree);
        return null;
      }

      options.onError(
        mod,
        isTauriError(error)
          ? error
          : { kind: "unknown", message: getErrorMessage(error) },
      );
      return null;
    }
  };

  const install: InstallWithCollectionFunction = async (
    mod,
    originalOptions,
    preselectedFileTree,
  ) => {
    const options = trackInstallOptions(mod, originalOptions);
    try {
      options.onStart(mod);

      if (mod.status === ModStatus.Installed) {
        throw new Error("Mod is already installed!");
      }

      // If a preselected file tree was provided, use it directly
      if (preselectedFileTree) {
        logger
          .withMetadata({
            modId: mod.remoteId,
            selectedFiles: preselectedFileTree.files.filter(
              (f) => f.is_selected,
            ).length,
          })
          .info("Using preselected file tree");

        return await performInstallation(mod, options, preselectedFileTree);
      }

      // Check if file tree was stored during download
      if (mod.installedFileTree) {
        logger
          .withMetadata({
            modId: mod.remoteId,
            totalFiles: mod.installedFileTree.total_files,
            hasMultipleFiles: mod.installedFileTree.has_multiple_files,
            hasInstalledVpks: !!mod.installedVpks?.length,
          })
          .info("Using stored file tree from download");

        // Call onFileTreeAnalyzed callback if provided
        options.onFileTreeAnalyzed?.(mod, mod.installedFileTree);

        // If mod has multiple files, check if we already have a previous selection
        if (requiresFileSelection(mod.installedFileTree)) {
          // Reconciliation clears installedVpks for disabled mods. Their
          // manifest entry still proves the stored selection was installed.
          let previousSelection = previousInstallSelection(mod);
          if (!previousSelection) {
            const { manifest } = await getProfileVpkSnapshot(
              getActiveProfile()?.folderName ?? null,
            );
            previousSelection = previousInstallSelection(mod, manifest);
          }
          if (previousSelection) {
            logger
              .withMetadata({
                modId: mod.remoteId,
                selectedFiles: previousSelection.files.filter(
                  (f) => f.is_selected,
                ).length,
              })
              .info("Mod has previous VPK selection, using it for re-enable");

            // Installed VPKs have pakXX names. The stored tree retains the
            // original names and selection; renumbered paths cannot recover it.
            return await performInstallation(
              mod,
              options,
              previousSelection,
              true,
            );
          }

          // The variant picked in the download dialog already answers this
          // question, so don't ask it a second time on activation.
          const downloadTimeSelection = applyDownloadTimeSelection(
            mod,
            mod.installedFileTree,
          );
          if (downloadTimeSelection) {
            logger
              .withMetadata({
                modId: mod.remoteId,
                selectedFiles: downloadTimeSelection.files.filter(
                  (f) => f.is_selected,
                ).length,
                totalFiles: downloadTimeSelection.total_files,
              })
              .info("Using variant selected during download");

            return await performInstallation(
              mod,
              options,
              downloadTimeSelection,
              true,
            );
          }

          if (options.skipFileSelection) {
            options.onCancel?.(mod);
            return null;
          }

          // No previous selection - show file selector dialog
          logger
            .withMetadata({
              modId: mod.remoteId,
              totalFiles: mod.installedFileTree.total_files,
            })
            .info("Mod has multiple files, showing file selector dialog");

          openFileSelector(mod, options, mod.installedFileTree);

          // Return null - installation will proceed after user confirms selection
          return null;
        }

        // Single file - proceed with installation directly
        logger
          .withMetadata({
            modId: mod.remoteId,
            totalFiles: mod.installedFileTree.total_files,
          })
          .info(
            "Mod has single file or no files, proceeding with installation",
          );

        return await performInstallation(mod, options, mod.installedFileTree);
      }

      // Analyze file tree to check for multiple VPK files
      setIsAnalyzing(true);
      let fileTree: ModFileTree | null = null;

      try {
        logger
          .withMetadata({ modId: mod.remoteId })
          .info("Analyzing mod file tree");

        fileTree = await readModFileTree(mod);

        logger
          .withMetadata({
            modId: mod.remoteId,
            totalFiles: fileTree.total_files,
            hasMultipleFiles: fileTree.has_multiple_files,
          })
          .info("File tree analysis complete");

        // Call onFileTreeAnalyzed callback if provided
        options.onFileTreeAnalyzed?.(mod, fileTree);

        // If mod has multiple files, show file selector dialog
        if (fileTree.has_multiple_files) {
          // Same as above: a variant chosen at download time still counts here,
          // where the tree was rebuilt from the archives left in the mod folder.
          const downloadTimeSelection = applyDownloadTimeSelection(
            mod,
            fileTree,
          );
          if (downloadTimeSelection) {
            logger
              .withMetadata({
                modId: mod.remoteId,
                selectedFiles: downloadTimeSelection.files.filter(
                  (f) => f.is_selected,
                ).length,
                totalFiles: downloadTimeSelection.total_files,
              })
              .info("Using variant selected during download");

            setIsAnalyzing(false);
            return await performInstallation(
              mod,
              options,
              downloadTimeSelection,
              true,
            );
          }

          if (options.skipFileSelection) {
            setIsAnalyzing(false);
            options.onCancel?.(mod);
            return null;
          }

          logger
            .withMetadata({
              modId: mod.remoteId,
              totalFiles: fileTree.total_files,
            })
            .info("Mod has multiple files, showing file selector dialog");

          openFileSelector(mod, options, fileTree);

          // Return null - installation will proceed after user confirms selection
          return null;
        }

        // Single file or no files - proceed with installation directly
        logger
          .withMetadata({
            modId: mod.remoteId,
            totalFiles: fileTree.total_files,
          })
          .info(
            "Mod has single file or no files, proceeding with installation",
          );

        setIsAnalyzing(false);
        return await performInstallation(mod, options, fileTree);
      } catch (error) {
        setIsAnalyzing(false);
        logger
          .withMetadata({ modId: mod.remoteId })
          .withError(error)
          .warn(
            "File tree analysis failed, proceeding with direct installation",
          );

        // If analysis fails, proceed with installation without file tree
        // This handles cases where mod directory doesn't exist or analysis fails
        return await performInstallation(mod, options);
      }
    } catch (error) {
      setIsAnalyzing(false);
      logger
        .withMetadata({ modId: mod.remoteId })
        .withError(error)
        .error("Installation process failed");

      options.onError(
        mod,
        isTauriError(error)
          ? error
          : { kind: "unknown", message: getErrorMessage(error) },
      );
      return null;
    }
  };

  const confirmInstallation = async (fileTree: ModFileTree): Promise<void> => {
    if (!currentMod) {
      logger.error("No current mod for installation confirmation");
      return;
    }

    if (!currentOptions) {
      logger.error("No current options for installation confirmation");
      return;
    }

    logger
      .withMetadata({
        modId: currentMod.remoteId,
        selectedFiles: fileTree.files.filter((f) => f.is_selected).length,
      })
      .info("User confirmed installation");

    setShowFileSelector(false);

    try {
      await performInstallation(currentMod, currentOptions, fileTree);
    } finally {
      // Clean up state
      setCurrentMod(null);
      setCurrentOptions(null);
      setCurrentFileTree(null);
    }
  };

  const cancelInstallation = (): void => {
    if (currentMod && currentOptions) {
      logger
        .withMetadata({ modId: currentMod.remoteId })
        .info("User canceled installation");

      // Call onCancel callback to revert mod status
      currentOptions.onCancel?.(currentMod);
    }

    setShowFileSelector(false);
    setCurrentMod(null);
    setCurrentOptions(null);
    setCurrentFileTree(null);
  };

  return {
    install,
    isAnalyzing,
    currentFileTree,
    showFileSelector,
    setShowFileSelector,
    confirmInstallation,
    cancelInstallation,
    currentMod,
    currentOptions,
  };
};

export default useInstallWithCollection;
