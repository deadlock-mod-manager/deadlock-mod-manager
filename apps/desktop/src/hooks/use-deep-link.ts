import { RuntimeError } from "@deadlock-mods/common/client-errors";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { modDownloadsQueryOptions } from "@/hooks/use-mod-downloads";
import {
  applyArchiveSelection,
  mergeFileTreeAfterSwap,
  saveArchiveSelection,
} from "@/hooks/use-mod-options";
import type { ModEntryPoint } from "@/lib/analytics/schema";
import { getMod } from "@/lib/api-client";
import { downloadManager } from "@/lib/download/manager";
import { DownloadAlreadyQueuedError } from "@/lib/download/queue";
import { getErrorMessage } from "@/lib/errors";
import logger from "@/lib/logger";
import { fileIdFromDownloadUrl } from "@/lib/mod-interchange";
import { deriveActiveArchiveNames } from "@/lib/mods/mod-variants";
import { serializeSubmissionRef } from "@/lib/mods/submission-ref";
import {
  finishOneClickInstall,
  startOneClickInstall,
} from "@/lib/one-click-installs";
import { usePersistedStore } from "@/lib/store";
import { ModStatus } from "@/types/mods";
import useInstall from "./use-install";

export type DeepLinkData = {
  download_url: string;
  mod_type: string;
  mod_id: string;
};

const GAMEBANANA_MMDL_REGEX =
  /^https:\/\/(?:[^/]+\.)?gamebanana\.com\/mmdl\/(\d+)(?:[/?#]|$)/i;

export type OneClickInstall = (
  link: DeepLinkData,
  entryPoint: ModEntryPoint,
  onAccepted?: (slug: string) => void,
) => Promise<void>;

/**
 * Downloads and installs a GameBanana 1-click link into the active profile.
 * Mount once: the returned function is stable and de-duplicates by mod.
 */
export const useOneClickInstall = (): OneClickInstall => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const addMod = usePersistedStore((s) => s.addLocalMod);
  const setModStatus = usePersistedStore((s) => s.setModStatus);
  const setModProgress = usePersistedStore((s) => s.setModProgress);
  const setInstalledVpks = usePersistedStore((s) => s.setInstalledVpks);
  const getActiveProfile = usePersistedStore((s) => s.getActiveProfile);
  const { install } = useInstall();

  const handle: OneClickInstall = async (link, entryPoint, onAccepted) => {
    const { download_url, mod_id, mod_type } = link;
    const submissionType = mod_type.toLowerCase();
    const slug =
      submissionType === "mod" || submissionType === "sound"
        ? serializeSubmissionRef({
            provider: "gamebanana",
            submissionType,
            submissionId: mod_id,
          })
        : null;
    const fileId = download_url.match(GAMEBANANA_MMDL_REGEX)?.[1];

    if (!slug || !fileId) {
      logger.warn("Rejected invalid deep-link payload");
      toast.error(t("mods.invalidDeepLink"));
      return;
    }

    // Prevent duplicate processing of the same mod
    if (!startOneClickInstall(slug, entryPoint)) {
      logger
        .withMetadata({ remoteId: slug })
        .warn("Already processing deep link for mod");
      return;
    }

    logger.withMetadata({ remoteId: slug, fileId }).info("Deep link received");

    try {
      onAccepted?.(slug);

      // Fetch mod details from the API
      const modData = await getMod(slug);

      // Record the file as the download dialog would, under the name the
      // mod's file list and Manage files know it by.
      const { downloads } = await queryClient.fetchQuery({
        ...modDownloadsQueryOptions(modData.remoteId),
        staleTime: 0,
      });
      const requested = downloads.find(
        (download) => fileIdFromDownloadUrl(download.url) === Number(fileId),
      );
      if (!requested) {
        throw new RuntimeError("The linked file is not offered by this mod");
      }
      const archiveNames = downloads.map((download) => download.name);

      // Check if mod is already installed BEFORE downloading
      const currentMods = usePersistedStore.getState().localMods;
      const existingMod = currentMods.find(
        (m) => m.remoteId === modData.remoteId,
      );
      if (existingMod?.status === ModStatus.Installed) {
        const activeArchiveNames = deriveActiveArchiveNames(existingMod);
        if (activeArchiveNames.has(requested.name)) {
          logger
            .withMetadata({ remoteId: modData.remoteId })
            .info("Mod already installed, skipping download and installation");
          toast.success(
            t("mods.deepLinkAlreadyInstalled", { name: modData.name }),
          );
          // Remove from processing set since we're done
          finishOneClickInstall(slug);
          return;
        }

        // Another file of an installed mod is added, as Manage files would.
        const names = { file: requested.name, name: modData.name };
        toast.success(t("mods.deepLinkAddingFile", names));
        const selection = {
          selectedArchives: [requested],
          deselectedArchives: [],
          allCheckedArchiveNames: [...activeArchiveNames, requested.name],
        };
        try {
          const applied = await applyArchiveSelection(existingMod, selection, {
            profileFolder: getActiveProfile()?.folderName ?? null,
            archiveNames,
            setProgress: () => {},
            t,
          });
          saveArchiveSelection(existingMod, applied, selection, archiveNames);
          toast.success(t("mods.deepLinkFileAdded", names));
        } catch (error) {
          logger
            .withMetadata({ remoteId: modData.remoteId, fileId })
            .withError(error)
            .error("Failed to add linked file to installed mod");
          toast.error(
            t("mods.deepLinkAddFileError", {
              ...names,
              message: getErrorMessage(error),
            }),
          );
        } finally {
          finishOneClickInstall(slug);
        }
        return;
      }

      toast.success(t("mods.deepLinkPreparing"));

      const downloadFiles = [requested];

      // Add mod to local store with download info
      addMod(modData, { downloads, selectedDownloads: downloadFiles });

      // Start direct download and installation using the provided URL
      toast.success(t("mods.deepLinkStarting"));

      const activeProfile = getActiveProfile();
      const profileFolder = activeProfile?.folderName ?? null;

      downloadManager.addToQueue({
        ...modData,
        downloads: downloadFiles,
        profileFolder,
        analyticsEntryPoint: entryPoint,
        onStart: () => {
          setModStatus(modData.remoteId, ModStatus.Downloading);
          logger
            .withMetadata({ remoteId: modData.remoteId })
            .info("Started direct download for mod");
        },
        onProgress: (progress) => {
          setModProgress(modData.remoteId, progress);
        },
        onComplete: async (path) => {
          setModStatus(modData.remoteId, ModStatus.Downloaded);

          logger
            .withMetadata({ remoteId: modData.remoteId })
            .info("Download completed, starting auto-installation for mod");
          toast.success(t("mods.deepLinkDownloaded", { name: modData.name }));

          // Create a local mod object for installation
          const localMod = {
            ...modData,
            path,
            status: ModStatus.Downloaded,
          };

          // Automatically start installation
          try {
            await install(localMod, {
              analyticsEntryPoint: entryPoint,
              onStart: (mod) => {
                setModStatus(mod.remoteId, ModStatus.Installing);
                logger
                  .withMetadata({ remoteId: mod.remoteId })
                  .info("Started auto-installation for mod");
              },
              onComplete: (mod, result) => {
                setModStatus(mod.remoteId, ModStatus.Installed);
                // The install lists its files without their archives; keep
                // the ones the download recorded, which Manage files reads.
                const downloaded = usePersistedStore
                  .getState()
                  .localMods.find(
                    (m) => m.remoteId === mod.remoteId,
                  )?.installedFileTree;
                setInstalledVpks(
                  mod.remoteId,
                  result.installed_vpks,
                  result.file_tree &&
                    mergeFileTreeAfterSwap(
                      downloaded,
                      result.file_tree,
                      archiveNames,
                    ),
                );
                toast.success(t("mods.deepLinkInstalled", { name: mod.name }));
                logger
                  .withMetadata({ remoteId: mod.remoteId })
                  .info("Auto-installation completed for mod");
                // Remove from processing set when fully complete
                finishOneClickInstall(slug);
              },
              onCancel: (mod) => {
                setModStatus(mod.remoteId, ModStatus.Downloaded);
                finishOneClickInstall(slug);
              },
              onError: (mod, error) => {
                setModStatus(mod.remoteId, ModStatus.Downloaded);
                toast.error(
                  t("mods.deepLinkInstallError", {
                    name: mod.name,
                    message: error.message,
                  }),
                );
                logger
                  .withMetadata({ remoteId: mod.remoteId })
                  .withError(error)
                  .error("Auto-installation failed for mod");
                // Remove from processing set on error
                finishOneClickInstall(slug);
              },
            });
          } catch (error) {
            logger.withError(error).error("Failed to start auto-installation");
            toast.error(
              t("mods.deepLinkInstallStartError", { name: modData.name }),
            );
            // Remove from processing set on error
            finishOneClickInstall(slug);
          }
        },
        onError: (error) => {
          if (!(error instanceof DownloadAlreadyQueuedError)) {
            setModStatus(modData.remoteId, ModStatus.FailedToDownload);
          }
          toast.error(
            t("downloads.downloadError", {
              name: modData.name,
              message: error.message,
            }),
          );
          logger
            .withMetadata({ remoteId: modData.remoteId })
            .withError(error)
            .error("Direct download failed for mod");
          // Remove from processing set on error
          finishOneClickInstall(slug);
        },
      });
    } catch (error) {
      logger.withError(error).error("Failed to process deep link");
      toast.error(t("mods.deepLinkError"));
      // Remove from processing set on error
      finishOneClickInstall(slug);
    }
  };

  const handleRef = useRef(handle);
  handleRef.current = handle;

  return useCallback<OneClickInstall>(
    (link, entryPoint, onAccepted) =>
      handleRef.current(link, entryPoint, onAccepted),
    [],
  );
};

export const useDeepLink = (installFromLink: OneClickInstall) => {
  // useNavigate changes identity on every route change; reading it through a
  // ref keeps the listener registered once.
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  useEffect(() => {
    let unlisten: (() => void) | undefined;

    const setupDeepLinkListener = async () => {
      try {
        logger.debug("Setting up deep link listener");

        // A clicked link shows its mod, unlike background Remote Installs.
        const install = (link: DeepLinkData) =>
          installFromLink(link, "deep_link", (slug) =>
            navigateRef.current(`/mods/${slug}`),
          );
        unlisten = await listen<DeepLinkData>("deep-link-received", (event) =>
          install(event.payload),
        );

        // Rust holds the link that started the app, since it arrived before this listener existed.
        const startupLink = await invoke<DeepLinkData | null>(
          "take_startup_deep_link",
        );
        if (startupLink) {
          void install(startupLink);
        }
      } catch (error) {
        logger.withError(error).error("Failed to setup deep link listener");
      }
    };

    setupDeepLinkListener();

    // Cleanup function
    return () => {
      if (unlisten) {
        unlisten();
      }
    };
  }, [installFromLink]);
};
