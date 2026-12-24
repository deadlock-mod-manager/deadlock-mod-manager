import type { ModDto } from "@deadlock-mods/shared";
import { useTranslation } from "react-i18next";
import { queueModDownload } from "@/hooks/use-download";
import useInstall from "@/hooks/use-install";
import { mergeFileTreeAfterSwap } from "@/hooks/use-mod-options";
import type { ModEntryPoint } from "@/lib/analytics/schema";
import { clearFailedDownload } from "@/lib/download/clear-failed-download";
import { showDownloadInToast } from "@/lib/download/download-toast";
import { downloadManager } from "@/lib/download/manager";
import { DownloadAlreadyQueuedError } from "@/lib/download/queue";
import { getErrorMessage } from "@/lib/errors";
import { isGameRunningError } from "@/lib/game-guard";
import { createLogger } from "@/lib/logger";
import { createModToast } from "@/lib/mods/mod-toast";
import {
  finishOneClickInstall,
  oneClickToastId,
  startOneClickInstall,
} from "@/lib/one-click-installs";
import { reportModResult } from "@/lib/report-result";
import { usePersistedStore } from "@/lib/store";
import { findLocalMod } from "@/lib/store/selectors";
import { toastRetryAction } from "@/lib/toast-retry-action";
import { formatSize } from "@/lib/utils";
import type { NativeSourceProvenance } from "@/types/generated/NativeSourceProvenance";
import { type ModDownloadItem, ModStatus } from "@/types/mods";
import type { ProfileId } from "@/types/profiles";

const logger = createLogger("linked-mod-install");

interface LinkedModRequest {
  /** What the install is registered under in {@link startOneClickInstall}. */
  slug: string;
  mod: ModDto & { source?: NativeSourceProvenance };
  selectedFiles: ModDownloadItem[];
  allFiles: ModDownloadItem[];
  entryPoint: ModEntryPoint;
  /**
   * Keep the archive each file came from, which the install result leaves out
   * and Manage files reads.
   */
  keepArchiveNames?: boolean;
}

/** The profile an install started in, which it never leaves. */
interface ProfiledRequest extends LinkedModRequest {
  profileId: ProfileId;
  profileFolder: string | null;
}

/** Missing once the user switches to another profile. */
const libraryMod = ({ mod, profileId }: ProfiledRequest) => {
  const { activeProfileId, localMods } = usePersistedStore.getState();
  return activeProfileId === profileId
    ? findLocalMod(localMods, mod.remoteId)
    : undefined;
};

const toastFor = ({ slug, mod }: LinkedModRequest) =>
  createModToast(oneClickToastId(slug), mod);

/**
 * Downloads and installs a mod from a website link, in one toast. The caller
 * registers the install first; every way it can end unregisters it.
 */
export const useLinkedModInstall = () => {
  const { t } = useTranslation();
  const { install } = useInstall();

  const installDownloaded = async (request: ProfiledRequest) => {
    const { slug, mod, allFiles, entryPoint, keepArchiveNames } = request;
    const { remoteId, name } = mod;
    const { setModStatus, setInstalledVpks } = usePersistedStore.getState();
    const modToast = toastFor(request);

    const endWithoutInstall = () => {
      finishOneClickInstall(slug);
      modToast.notice(t("mods.installToast.notInstalled", { name }), {
        description: t("mods.installToast.notInstalledBody"),
      });
    };
    const fail = (description: string) => {
      finishOneClickInstall(slug);
      reportModResult(
        modToast,
        "failed",
        t("mods.installToast.failed", { name }),
        {
          description,
          action: toastRetryAction(t("mods.installToast.retry"), () => {
            if (!startOneClickInstall(slug, entryPoint)) return;
            if (libraryMod(request)?.status === ModStatus.Downloaded) {
              void installDownloaded(request);
              return;
            }
            finishOneClickInstall(slug);
            modToast.dismiss();
          }),
        },
      );
    };

    const localMod = libraryMod(request);
    if (!localMod) {
      endWithoutInstall();
      return;
    }

    modToast.working(t("mods.installToast.installing", { name }), {
      description: t("mods.installToast.applying"),
      progress: 1,
    });
    try {
      await install(
        { ...localMod, ...mod },
        {
          analyticsEntryPoint: entryPoint,
          onStart: () => setModStatus(remoteId, ModStatus.Installing),
          onComplete: (_mod, result) => {
            setModStatus(remoteId, ModStatus.Installed);
            setInstalledVpks(
              remoteId,
              result.installed_vpks,
              keepArchiveNames && result.file_tree
                ? mergeFileTreeAfterSwap(
                    libraryMod(request)?.installedFileTree,
                    result.file_tree,
                    allFiles.map((file) => file.name),
                  )
                : result.file_tree,
            );
            finishOneClickInstall(slug);
            reportModResult(
              modToast,
              "succeeded",
              t("mods.deepLinkInstalled", { name }),
            );
          },
          onCancel: () => {
            setModStatus(remoteId, ModStatus.Downloaded);
            endWithoutInstall();
          },
          onError: (_mod, error) => {
            setModStatus(remoteId, ModStatus.Downloaded);
            if (isGameRunningError(error)) {
              endWithoutInstall();
              return;
            }
            logger
              .withMetadata({ remoteId })
              .withError(error)
              .error("Failed to install linked mod");
            fail(error.message);
          },
        },
      );
    } catch (error) {
      logger
        .withMetadata({ remoteId })
        .withError(error)
        .error("Failed to start installing linked mod");
      fail(getErrorMessage(error));
    }
  };

  const downloadAndInstall = (
    request: ProfiledRequest,
    operationKind: "download" | "retry" = "download",
  ) => {
    const { slug, mod, selectedFiles, allFiles, entryPoint, profileFolder } =
      request;
    const { remoteId, name } = mod;
    const modToast = toastFor(request);
    const download = showDownloadInToast({
      modToast,
      modId: remoteId,
      title: t("mods.installToast.installing", { name }),
      t,
      onDiscard: () => finishOneClickInstall(slug),
    });

    queueModDownload(mod, selectedFiles, {
      allFiles,
      profileFolder,
      analyticsEntryPoint: entryPoint,
      analyticsOperationKind: operationKind,
      onProgress: ({ percentage, progressTotal, total }) =>
        download.onProgress(
          percentage / 100,
          total > 0
            ? t("mods.installToast.downloadingBytes", {
                done: formatSize(progressTotal),
                total: formatSize(total),
              })
            : undefined,
        ),
      onComplete: () => {
        download.stop();
        void installDownloaded(request);
      },
      onCancel: () => {
        download.stop();
        finishOneClickInstall(slug);
        modToast.notice(t("mods.installToast.cancelled", { name }));
      },
      onError: (error) => {
        download.stop();
        finishOneClickInstall(slug);
        if (error instanceof DownloadAlreadyQueuedError) {
          modToast.notice(error.message);
          return;
        }
        logger
          .withMetadata({ remoteId })
          .withError(error)
          .error("Failed to download linked mod");
        failDownload(request, error.message);
      },
    });
  };

  const failDownload = (request: ProfiledRequest, description: string) =>
    reportModResult(
      toastFor(request),
      "failed",
      t("mods.installToast.failed", { name: request.mod.name }),
      {
        description,
        action: toastRetryAction(
          t("mods.installToast.retry"),
          () => void retryDownload(request),
        ),
      },
    );

  const retryDownload = async (request: ProfiledRequest) => {
    const { slug, mod, entryPoint, profileId, profileFolder } = request;
    const { remoteId, name } = mod;
    if (!startOneClickInstall(slug, entryPoint)) return;
    const modToast = toastFor(request);
    // Retried from the Downloads page, deleted, or left in another profile since
    // the toast appeared.
    if (
      libraryMod(request)?.status !== ModStatus.FailedToDownload ||
      downloadManager.isQueued(remoteId)
    ) {
      finishOneClickInstall(slug);
      modToast.dismiss();
      return;
    }

    const { setModStatus } = usePersistedStore.getState();
    setModStatus(remoteId, ModStatus.Downloading);
    modToast.working(t("mods.installToast.installing", { name }), {
      description: t("mods.installToast.waiting"),
    });
    try {
      await clearFailedDownload(remoteId, profileFolder);
    } catch (error) {
      setModStatus(remoteId, ModStatus.FailedToDownload, profileId);
      finishOneClickInstall(slug);
      if (isGameRunningError(error)) {
        modToast.notice(t("mods.installToast.cancelled", { name }));
        return;
      }
      logger
        .withMetadata({ remoteId })
        .withError(error)
        .error("Failed to clear a failed download of a linked mod");
      failDownload(request, getErrorMessage(error));
      return;
    }
    // Queueing adds the mod to the active profile.
    if (!libraryMod(request)) {
      setModStatus(remoteId, ModStatus.FailedToDownload, profileId);
      finishOneClickInstall(slug);
      modToast.dismiss();
      return;
    }
    downloadAndInstall(request, "retry");
  };

  return (request: LinkedModRequest) => {
    const { activeProfileId, getActiveProfile } = usePersistedStore.getState();
    downloadAndInstall({
      ...request,
      profileId: activeProfileId,
      profileFolder: getActiveProfile()?.folderName ?? null,
    });
  };
};
