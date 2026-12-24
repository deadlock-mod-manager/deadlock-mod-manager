import type { ModDto } from "@deadlock-mods/shared";
import type { z } from "zod";
import { ModDownloadDtoSchema } from "@deadlock-mods/shared";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { useState } from "react";
import { modEntryPoint } from "@/lib/analytics/client";
import type { ModEntryPoint } from "@/lib/analytics/schema";
import { useTranslation } from "react-i18next";
import { detectHeroForMod } from "@/hooks/use-hero-detection";
import { clearFailedDownload } from "@/lib/download/clear-failed-download";
import { downloadManager } from "@/lib/download/manager";
import {
  DownloadAlreadyQueuedError,
  DownloadCancelledError,
} from "@/lib/download/queue";
import { getErrorMessage } from "@/lib/errors";
import { createModToast } from "@/lib/mods/mod-toast";
import { getQueuedDownloads } from "@/lib/mods/mod-variants";
import logger from "@/lib/logger";
import { reportModResult } from "@/lib/report-result";
import { usePersistedStore } from "@/lib/store";
import { findLocalMod, selectStoreFilters } from "@/lib/store/selectors";
import { type ModDownloadItem, ModStatus, type Progress } from "@/types/mods";
import { isGameRunningError } from "@/lib/game-guard";
import {
  getNativeSourceMod,
  getNativeSourceRecord,
  isNativeSourceMod,
  nativeModDownloads,
  nativeSourceProvenance,
} from "@/lib/mod-sources";
import type { NativeSourceMod } from "@/types/generated/NativeSourceMod";
import type { NativeSourceProvenance } from "@/types/generated/NativeSourceProvenance";
import { nativeComponentDownloads } from "@/lib/mods/native-update-selection";

type ModDownloadDto = z.infer<typeof ModDownloadDtoSchema>;

type QueueModDownloadOptions = {
  /** Every file the mod offers, kept so the selection can be changed later. */
  allFiles: ModDownloadItem[];
  profileFolder: string | null;
  analyticsEntryPoint?: ModEntryPoint;
  analyticsOperationKind?: "download" | "retry";
  /** Marks the mod as a squad download nobody accepted yet. */
  forSquad?: boolean;
  onProgress?: (progress: Progress) => void;
  onComplete?: () => void;
  /** The user cancelled the download, which is not an error to report. */
  onCancel?: () => void;
  onError?: (error: Error) => void;
};

/**
 * Adds a mod to the library and queues its selected files. Library status,
 * progress, and hero detection follow the download; callers only add their
 * own feedback.
 */
export const queueModDownload = (
  mod: ModDto & { source?: NativeSourceProvenance },
  selectedFiles: ModDownloadItem[],
  {
    allFiles,
    profileFolder,
    onProgress,
    onComplete,
    onCancel,
    onError,
    analyticsEntryPoint,
    analyticsOperationKind,
    forSquad,
  }: QueueModDownloadOptions,
) => {
  const { addLocalMod, setModStatus, setModProgress, setDetectedHero } =
    usePersistedStore.getState();

  const source = mod.source
    ? {
        ...mod.source,
        artifactIds: selectedFiles.flatMap((file) => {
          const artifactId = file.url.split("/").pop();
          return artifactId ? [decodeURIComponent(artifactId)] : [];
        }),
      }
    : undefined;
  addLocalMod(mod, {
    downloads: allFiles,
    selectedDownloads: selectedFiles,
    source,
    ...(forSquad && { downloadedForSquad: true }),
  });

  // Archives install in the mod's download order, which sets the default
  // load order of their VPKs.
  const fileNames = allFiles.map((file) => file.name);
  const orderedFiles = [...selectedFiles].sort(
    (a, b) => fileNames.indexOf(a.name) - fileNames.indexOf(b.name),
  );

  return downloadManager.addToQueue({
    ...mod,
    source,
    downloads: orderedFiles,
    profileFolder,
    analyticsEntryPoint,
    analyticsOperationKind,
    onStart: () => {
      logger.withMetadata({ mod: mod.remoteId }).info("Starting download");
      setModStatus(mod.remoteId, ModStatus.Downloading);
    },
    onProgress: (progress) => {
      setModProgress(mod.remoteId, progress);
      onProgress?.(progress);
    },
    onComplete: (path) => {
      logger
        .withMetadata({ mod: mod.remoteId, path })
        .info("Download complete");
      setModStatus(mod.remoteId, ModStatus.Downloaded);
      onComplete?.();

      detectHeroForMod(mod.remoteId)
        .then((result) => {
          setDetectedHero(mod.remoteId, result);
        })
        .catch((err) => {
          logger
            .withMetadata({ mod: mod.remoteId })
            .withError(err instanceof Error ? err : new Error(String(err)))
            .warn("Failed to detect hero after download");
        });
    },
    onError: (error) => {
      if (!(error instanceof DownloadAlreadyQueuedError)) {
        setModStatus(mod.remoteId, ModStatus.FailedToDownload);
      }
      if (error instanceof DownloadCancelledError) {
        onCancel?.();
        return;
      }
      onError?.(error);
    },
  });
};

export const useDownload = (
  mod: ModDto | undefined,
  availableFiles: ModDownloadDto[],
  entryPoint?: ModEntryPoint,
) => {
  const { t } = useTranslation();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [nativeSelection, setNativeSelection] =
    useState<NativeSourceMod | null>(null);
  const setModStatus = usePersistedStore((state) => state.setModStatus);
  const getActiveProfile = usePersistedStore((state) => state.getActiveProfile);

  const localMod = usePersistedStore((state) =>
    findLocalMod(state.localMods, mod?.remoteId),
  );

  const downloadSelectedFiles = async (
    selectedFiles: ModDownloadItem[],
    /**
     * The retry path pins the profile it cleaned up for: switching profiles
     * while the purge runs would otherwise queue the download into a folder
     * that was never cleared.
     */
    pinnedProfileFolder?: string | null,
    allFiles: ModDownloadDto[] = availableFiles,
    operationKind: "download" | "retry" = "download",
    selectedSource?: NativeSourceProvenance,
  ) => {
    if (!mod || selectedFiles.length === 0) {
      return;
    }

    const { pathname } = window.location;
    const profileFolder =
      pinnedProfileFolder === undefined
        ? (getActiveProfile()?.folderName ?? null)
        : pinnedProfileFolder;

    const resolvedMod = isNativeSourceMod(mod.remoteId)
      ? (await getNativeSourceMod(mod.remoteId)).mod
      : mod;
    const downloadMod = selectedSource
      ? { ...resolvedMod, source: selectedSource }
      : localMod?.source
        ? { ...resolvedMod, source: localMod.source }
        : resolvedMod;
    const modToast = createModToast(
      `download:${mod.remoteId}`,
      mod,
      (localMod?.installedVpks?.length ?? 0) > 0 ? "on" : "off",
    );
    return queueModDownload(downloadMod, selectedFiles, {
      allFiles,
      profileFolder,
      analyticsOperationKind: operationKind,
      analyticsEntryPoint:
        entryPoint ??
        modEntryPoint(
          pathname,
          !!selectStoreFilters(
            usePersistedStore.getState(),
            pathname === "/maps",
          ).searchQuery,
        ),
      onComplete: () => {
        setIsDialogOpen(false);
        reportModResult(
          modToast,
          "succeeded",
          t("downloads.downloadComplete", { name: mod.name }),
        );
      },
      onCancel: () => setIsDialogOpen(false),
      onError: (error) => {
        setIsDialogOpen(false);
        if (error instanceof DownloadAlreadyQueuedError) {
          toast.info(error.message);
          return;
        }
        reportModResult(
          modToast,
          "failed",
          t("downloads.downloadFailed", { name: mod.name }),
          { description: error.message },
        );
      },
    });
  };

  /**
   * `files` lets callers that fetch the file list on click pass it straight
   * through, since the hook's `availableFiles` only catches up on the next render.
   */
  const initiateDownload = async (files: ModDownloadDto[] = availableFiles) => {
    if (!mod) {
      toast.error(t("downloads.retryFetchError"));
      return;
    }

    if (!files || files.length === 0) {
      toast.error(t("downloads.retryNoFiles"));
      return;
    }

    if (isNativeSourceMod(mod.remoteId)) {
      const record = await getNativeSourceRecord(mod.remoteId);
      if (record.listing.release?.installation.mode === "components") {
        setNativeSelection(record);
        return;
      }
    }

    // If only one file, download directly without showing dialog
    if (files.length === 1) {
      return downloadSelectedFiles(files, undefined, files);
    }

    // Multiple files - show selection dialog
    setIsDialogOpen(true);
  };

  const confirmNativeSelection = async (componentIds: string[]) => {
    if (!nativeSelection?.listing.release) return;
    const { source, listing } = nativeSelection;
    const release = nativeSelection.listing.release;
    const files = nativeModDownloads(source, listing);
    const selectedFiles = nativeComponentDownloads(
      release.installation,
      componentIds,
      files,
    );
    await downloadSelectedFiles(selectedFiles, undefined, files, "download", {
      ...nativeSourceProvenance(source, listing),
      componentIds,
    });
    setNativeSelection(null);
  };

  /**
   * Starts the download over from nothing. What a failed attempt leaves on disk
   * - a truncated archive, a stale `.partial`, a half-extracted folder - is what
   * makes a plain re-queue fail in the same place again, which is why the way
   * out used to be deleting the mod and downloading it a second time. The store
   * entry stays, so the file selection and the mod's place in the library do too.
   *
   * The exception is a mod that already has files in the game: that is a failed
   * update, and clearing the slate there would take the working version with it.
   * Those retry the way they always have, on top of what is installed.
   *
   * `loadFallbackFiles` is only called when the mod has no persisted file
   * selection, so callers can defer a network fetch until it is needed.
   */
  const retryDownload = async (
    loadFallbackFiles: () => Promise<ModDownloadDto[]> = async () =>
      availableFiles,
  ) => {
    if (!mod) {
      toast.error(t("downloads.retryFetchError"));
      return;
    }

    const queuedDownloads = localMod ? getQueuedDownloads(localMod) : [];
    const retryFiles =
      queuedDownloads.length > 0 ? queuedDownloads : await loadFallbackFiles();

    if (retryFiles.length === 0) {
      toast.error(t("downloads.retryNoFiles"));
      return;
    }

    setModStatus(mod.remoteId, ModStatus.Downloading);
    const profileFolder = getActiveProfile()?.folderName ?? null;
    try {
      await clearFailedDownload(mod.remoteId, profileFolder);
      await downloadSelectedFiles(
        retryFiles,
        profileFolder,
        availableFiles,
        "retry",
      );
    } catch (err) {
      setModStatus(mod.remoteId, ModStatus.FailedToDownload);
      if (isGameRunningError(err)) return;
      const message = getErrorMessage(err);
      logger
        .withMetadata({ mod: mod.remoteId })
        .withError(err instanceof Error ? err : new Error(message))
        .error("Failed to retry download");
      toast.error(t("downloads.retryFailed"), { description: message });
    }
  };

  return {
    download: initiateDownload,
    retryDownload,
    downloadSelectedFiles,
    closeDialog: () => setIsDialogOpen(false),
    localMod,
    isDialogOpen,
    nativeSelection,
    confirmNativeSelection,
    cancelNativeSelection: () => setNativeSelection(null),
  };
};
