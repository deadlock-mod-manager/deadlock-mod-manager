import { analytics } from "@/lib/analytics";
import { DownloadInstallingError, DownloadQueue } from "./queue";
import i18n from "@/lib/i18n";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  DownloadableMod,
  DownloadFailure,
  DownloadFailureReason,
  DownloadSource,
  FontInfo,
  LocalMod,
  ModFileTree,
  Progress,
} from "@/types/mods";
import { createLogger } from "../logger";
import { isDownloadInProgress } from "./status";
import { usePersistedStore } from "../store";
import { ModStatus } from "@/types/mods";
import { isTauriError } from "@/types/tauri";
import type { ConfigFoundEvent } from "@/types/generated/ConfigFoundEvent";

const logger = createLogger("download-manager");

/**
 * The window's id for the download, on the events that settle one. `null` for
 * downloads the backend queued itself, which no window download owns.
 */
type AttemptId = string | null;

interface DownloadStartedEvent {
  modId: string;
  attemptId: AttemptId;
}

export interface DownloadProgressEvent {
  modId: string;
  attemptId: AttemptId;
  fileIndex: number;
  totalFiles: number;
  progress: number;
  progressTotal: number;
  total: number;
  transferSpeed: number;
  percentage: number;
  source: DownloadSource | null;
}

interface DownloadCompletedEvent {
  modId: string;
  attemptId: AttemptId;
  path: string;
}

interface DownloadFileTreeEvent {
  modId: string;
  attemptId: AttemptId;
  fileTree: ModFileTree;
}

interface DownloadExtractingEvent {
  modId: string;
  attemptId: AttemptId;
}

interface DownloadFontsFoundEvent {
  modId: string;
  fonts: FontInfo[];
}

interface DownloadErrorEvent {
  modId: string;
  attemptId: AttemptId;
  error: string;
  reason: DownloadFailureReason | null;
  retryAfterSecs: number | null;
}

/** Says whose side a server failure is on, in place of the raw HTTP error. */
const describeFailure = ({ reason }: DownloadFailure) =>
  reason === "sourceBusy"
    ? i18n.t("downloads.health.busyTitle")
    : i18n.t("downloads.health.stoppedTitle");

const cancelBackendDownload = async (modId: string) => {
  try {
    await invoke<void>("cancel_download", { modId });
  } catch (error) {
    if (!isTauriError(error) || error.kind !== "downloadInstalling") {
      throw error;
    }
    throw new DownloadInstallingError(
      i18n.t("downloads.cancelInstalling"),
      error,
    );
  }
};

interface BackendDownload {
  modId: string;
  attemptId: AttemptId;
}

const noop = () => undefined;

interface DownloadPausedEvent {
  modId: string;
}

interface DownloadResumedEvent {
  modId: string;
}

class DownloadManager {
  private downloads = new DownloadQueue({
    start: (properties) => analytics.start("mod_download", properties),
    queue: (mod, attemptId) => this.queueDownload(mod, attemptId),
    cancel: cancelBackendDownload,
    duplicateMessage: () => i18n.t("downloads.alreadyQueued"),
    // The mod's onError gets the same failure, and its caller tells the user.
    onQueueError: (error) => {
      logger.withError(error).error("Failed to queue download");
    },
    createAttemptId: () => crypto.randomUUID(),
  });
  private unlistenFns: UnlistenFn[] = [];
  private onFontsFoundHandler?: (
    modId: string,
    modName: string,
    fonts: FontInfo[],
  ) => void;
  private onConfigFoundHandler?: (event: ConfigFoundEvent) => void;

  async init() {
    const unlistenStarted = listen<DownloadStartedEvent>(
      "download-started",
      (event) => {
        // Marked before the progress patch below, which runs the selectors
        // that read it.
        const mod = this.downloads.start(
          event.payload.modId,
          event.payload.attemptId,
        );
        if (mod) {
          logger
            .withMetadata({
              modId: event.payload.modId,
              attemptId: event.payload.attemptId,
            })
            .info("Download started");
          usePersistedStore.getState().patchModProgress(event.payload.modId, {
            percentage: 0,
            speed: 0,
            source: undefined,
            failure: undefined,
            slowSince: Date.now(),
          });
          mod.onStart();
        }
      },
    );

    const unlistenProgress = listen<DownloadProgressEvent>(
      "download-progress",
      (event) => {
        // Progress means it is running: one resumed before its pause stopped it
        // carries on without starting again.
        const mod = this.downloads.start(
          event.payload.modId,
          event.payload.attemptId,
        );
        if (mod) {
          const progress: Progress = {
            progress: event.payload.progress,
            progressTotal: event.payload.progressTotal,
            total: event.payload.total,
            transferSpeed: event.payload.transferSpeed,
            percentage: event.payload.percentage,
            source: event.payload.source,
          };
          mod.onProgress(progress);
        }
      },
    );

    const unlistenCompleted = listen<DownloadCompletedEvent>(
      "download-completed",
      (event) => {
        const { modId, attemptId, path } = event.payload;
        if (this.downloads.getAttempt(modId, attemptId)) {
          logger.withMetadata({ modId, attemptId }).info("Download complete");
          this.downloads.complete(modId, attemptId, path);
        }
      },
    );

    const unlistenError = listen<DownloadErrorEvent>(
      "download-error",
      (event) => {
        const { modId, attemptId, error, reason, retryAfterSecs } =
          event.payload;
        if (this.downloads.getAttempt(modId, attemptId)) {
          logger
            .withMetadata({ modId, attemptId, reason, retryAfterSecs })
            .withError(new Error(error))
            .error("Download error");
          if (reason) {
            const failure = { reason, retryAfterSecs };
            usePersistedStore.getState().patchModProgress(modId, { failure });
            this.downloads.fail(modId, attemptId, describeFailure(failure));
          } else {
            this.downloads.fail(modId, attemptId, error);
          }
        }
      },
    );

    const unlistenExtracting = listen<DownloadExtractingEvent>(
      "download-extracting",
      (event) => {
        const { modId, attemptId } = event.payload;
        if (!this.downloads.getAttempt(modId, attemptId)) return;
        logger.withMetadata({ mod: modId }).info("Extracting archive for mod");
        usePersistedStore.getState().setModStatus(modId, ModStatus.Extracting);
      },
    );

    const unlistenFileTree = listen<DownloadFileTreeEvent>(
      "download-file-tree",
      (event) => {
        const mod = this.downloads.getAttempt(
          event.payload.modId,
          event.payload.attemptId,
        );
        if (mod) {
          logger
            .withMetadata({
              mod: event.payload.modId,
              totalFiles: event.payload.fileTree.total_files,
              hasMultiple: event.payload.fileTree.has_multiple_files,
            })
            .info("File tree received for mod");

          // Store file tree in mod metadata
          const store = usePersistedStore.getState();
          const localMod = store.localMods.find(
            (m) => m.remoteId === event.payload.modId,
          );
          if (localMod) {
            store.setInstalledVpks(
              event.payload.modId,
              localMod.installedVpks || [],
              event.payload.fileTree,
            );

            const archiveNames = new Set<string>();
            for (const f of event.payload.fileTree.files) {
              if (f.archive_name) archiveNames.add(f.archive_name);
            }
            if (archiveNames.size > 0) {
              store.setActiveVariantArchive(
                event.payload.modId,
                [...archiveNames].join(","),
              );
            }
          }
        }
      },
    );

    const unlistenFontsFound = listen<DownloadFontsFoundEvent>(
      "download-fonts-found",
      (event) => {
        if (this.onFontsFoundHandler) {
          const mod = this.downloads.getMod(event.payload.modId);
          const modName = mod?.name ?? event.payload.modId;
          logger
            .withMetadata({
              mod: event.payload.modId,
              fontCount: event.payload.fonts.length,
            })
            .info("Fonts found in mod download");
          this.onFontsFoundHandler(
            event.payload.modId,
            modName,
            event.payload.fonts,
          );
        }
      },
    );

    const unlistenConfigFound = listen<ConfigFoundEvent>(
      "download-config-found",
      (event) => {
        if (!this.onConfigFoundHandler) return;
        const mod = this.downloads.getMod(event.payload.modId);
        logger
          .withMetadata({
            mod: event.payload.modId,
            variantCount: event.payload.variants.length,
          })
          .info("Performance config found in mod download");
        this.onConfigFoundHandler({
          ...event.payload,
          modName: mod?.name ?? event.payload.modName,
        });
      },
    );

    const unlistenPaused = listen<DownloadPausedEvent>(
      "download-paused",
      (event) => {
        logger
          .withMetadata({ mod: event.payload.modId })
          .info("Download paused");
        this.downloads.pause(event.payload.modId);
        usePersistedStore
          .getState()
          .setModStatus(event.payload.modId, ModStatus.Paused);
      },
    );

    const unlistenResumed = listen<DownloadResumedEvent>(
      "download-resumed",
      (event) => {
        logger
          .withMetadata({ mod: event.payload.modId })
          .info("Download resumed");
        this.downloads.requeue(event.payload.modId);
        const store = usePersistedStore.getState();
        // The time spent paused is not the server being slow, and neither is the
        // wait in the queue a resumed download may have. The clock restarts when
        // the download does.
        store.patchModProgress(event.payload.modId, { slowSince: undefined });
        store.setModStatus(event.payload.modId, ModStatus.Downloading);
      },
    );

    this.unlistenFns.push(
      ...(await Promise.all([
        unlistenStarted,
        unlistenProgress,
        unlistenCompleted,
        unlistenExtracting,
        unlistenFileTree,
        unlistenFontsFound,
        unlistenConfigFound,
        unlistenPaused,
        unlistenResumed,
        unlistenError,
      ])),
    );

    await this.reconcileStaleDownloads();
  }

  private async reconcileStaleDownloads() {
    let activeDownloads: BackendDownload[] = [];
    try {
      activeDownloads = await this.getAllDownloads();
    } catch (error) {
      logger
        .withError(error)
        .warn("Could not fetch active downloads for reconciliation");
      return;
    }

    // A webview reload drops the queue entries that route backend events to a
    // mod, so a download the backend kept running can never report progress or
    // completion. Cancel it; the stale scan below then offers a retry. It is
    // adopted first, so one whose files are already going into the game refuses
    // the cancel and its own outcome settles it, even if that arrives before
    // the refusal does.
    await Promise.allSettled(
      activeDownloads
        .filter(({ modId }) => !this.isQueued(modId))
        .map(async ({ modId, attemptId }) => {
          logger
            .withMetadata({ mod: modId })
            .warn("Cancelling backend download orphaned by a reload");
          const adopted =
            attemptId !== null && this.adoptOrphan(modId, attemptId);
          try {
            if (adopted) {
              await this.downloads.cancel(modId);
            } else {
              await cancelBackendDownload(modId);
            }
          } catch (error) {
            if (error instanceof DownloadInstallingError) {
              logger
                .withMetadata({ mod: modId })
                .info("Orphaned download is already installing; following it");
              return;
            }
            if (adopted) this.downloads.release(modId, attemptId);
            logger
              .withMetadata({ mod: modId })
              .withError(error)
              .warn("Failed to cancel orphaned download");
          }
        }),
    );

    const store = usePersistedStore.getState();
    // Any mod left in a transient in-flight state (Downloading, Paused,
    // Extracting) without a queue entry is stale and should be flagged as failed
    // so the UI doesn't show a phantom queue.
    // setModStatus resolves a mod through the active profile's list, so the scan
    // has to read from there as well: a mod present only in localMods would be
    // flagged here and then dropped by the writer as "Mod not found".
    const trackedMods =
      store.profiles[store.activeProfileId]?.mods ?? store.localMods;
    const staleMods = trackedMods.filter(
      (mod) => isDownloadInProgress(mod.status) && !this.isQueued(mod.remoteId),
    );

    for (const mod of staleMods) {
      logger
        .withMetadata({ mod: mod.remoteId, previousStatus: mod.status })
        .warn(
          "Stale in-flight download status on startup (no queue entry); marking as FailedToDownload",
        );
      store.setModStatus(mod.remoteId, ModStatus.FailedToDownload);
    }
  }

  /** Whether the mod is in the library, so its download could be adopted. */
  private adoptOrphan(modId: string, attemptId: string) {
    const store = usePersistedStore.getState();
    const mod = (
      store.profiles[store.activeProfileId]?.mods ?? store.localMods
    ).find(({ remoteId }) => remoteId === modId);
    if (!mod) return false;
    const profileId = store.activeProfileId;
    this.downloads.adopt(
      {
        ...mod,
        onStart: noop,
        onProgress: noop,
        onComplete: () =>
          store.setModStatus(modId, ModStatus.Downloaded, profileId),
        onError: () =>
          store.setModStatus(modId, ModStatus.FailedToDownload, profileId),
      },
      attemptId,
    );
    return true;
  }

  setFontsFoundHandler(
    handler: (modId: string, modName: string, fonts: FontInfo[]) => void,
  ) {
    this.onFontsFoundHandler = handler;
  }

  setConfigFoundHandler(handler?: (event: ConfigFoundEvent) => void) {
    this.onConfigFoundHandler = handler;
  }

  async cleanup() {
    for (const unlisten of this.unlistenFns) {
      unlisten();
    }
    this.unlistenFns = [];
    this.downloads.clear();
  }

  /** Whether a download for the mod is still waiting for its outcome. */
  isQueued(modId: string) {
    return this.downloads.getMod(modId) !== undefined;
  }

  /**
   * Whether the mod is Downloading but still waiting its turn. Read it inside a
   * store selector: the flag behind it is not store state, but every event that
   * changes it also writes to the store, and that write runs the selector again.
   */
  isWaiting({ remoteId, status }: Pick<LocalMod, "remoteId" | "status">) {
    return (
      status === ModStatus.Downloading && !this.downloads.isStarted(remoteId)
    );
  }

  hasRunningDownloads() {
    return this.downloads.hasRunning();
  }

  addToQueue(mod: DownloadableMod) {
    this.downloads.add(mod);
  }

  private async queueDownload(mod: DownloadableMod, attemptId: string) {
    if (!mod.downloads || mod.downloads.length === 0) {
      throw new Error("No downloads available for this mod");
    }

    logger
      .withMetadata({
        modId: mod.remoteId,
        attemptId,
        files: mod.downloads.length,
      })
      .debug("Queueing download for mod");

    // Downloads run one at a time, so a retry can wait behind another one with
    // its last attempt's progress and slow clock still set. The clock restarts
    // when it starts.
    const store = usePersistedStore.getState();
    if (store.getModProgress(mod.remoteId) !== undefined) {
      store.patchModProgress(mod.remoteId, {
        percentage: 0,
        speed: 0,
        slowSince: undefined,
      });
    }

    const profileFolder = mod.profileFolder ?? null;

    const files = mod.downloads.map((d) => ({
      url: d.url,
      name: d.name,
      size: d.size || 0,
      md5Checksum: d.md5Checksum,
    }));
    const { fileserverPreference } = usePersistedStore.getState();

    await invoke("queue_download", {
      modId: mod.remoteId,
      attemptId,
      files,
      profileFolder,
      fileserverPreference,
      isMap: mod.isMap,
      sourceComponentIds: mod.source?.componentIds,
    });
  }

  async cancelDownload(modId: string) {
    try {
      const tracked = await this.downloads.cancel(modId);
      // Without a queue entry no callback settles the mod, so it would stay
      // stuck in its in-flight status.
      if (!tracked) {
        usePersistedStore
          .getState()
          .setModStatus(modId, ModStatus.FailedToDownload);
      }
      logger.withMetadata({ mod: modId }).info("Download cancelled");
    } catch (error) {
      logger.withError(error).error("Failed to cancel download");
      throw error;
    }
  }

  /** Cancels without download completion or error feedback. */
  async discardDownload(modId: string) {
    if (!this.isQueued(modId)) return;
    try {
      await this.downloads.cancel(modId, false);
    } catch (error) {
      // The download may have ended while the cancel was in flight.
      if (this.isQueued(modId)) {
        logger.withError(error).error("Failed to cancel download");
        throw error;
      }
    }
    // The mod outlives a delete that fails after this, so it can't stay in flight.
    if (!this.isQueued(modId)) {
      usePersistedStore
        .getState()
        .setModStatus(modId, ModStatus.FailedToDownload);
    }
    logger.withMetadata({ mod: modId }).info("Download discarded");
  }

  async pauseDownload(modId: string) {
    try {
      await invoke("pause_download", { modId });
      logger.withMetadata({ mod: modId }).info("Pause requested");
    } catch (error) {
      logger.withError(error).error("Failed to pause download");
      throw error;
    }
  }

  async resumeDownload(modId: string) {
    try {
      await invoke("resume_download", { modId });
      logger.withMetadata({ mod: modId }).info("Resume requested");
    } catch (error) {
      logger.withError(error).error("Failed to resume download");
      throw error;
    }
  }

  async getDownloadStatus(modId: string) {
    try {
      return await invoke("get_download_status", { modId });
    } catch (error) {
      logger.withError(error).error("Failed to get download status");
      throw error;
    }
  }

  async getAllDownloads() {
    try {
      return await invoke<BackendDownload[]>("get_all_downloads");
    } catch (error) {
      logger.withError(error).error("Failed to get all downloads");
      throw error;
    }
  }
}

export const downloadManager = new DownloadManager();
