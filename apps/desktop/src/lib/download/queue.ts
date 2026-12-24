import {
  BaseError,
  GenericErrorCode,
} from "@deadlock-mods/common/client-errors";
import { notifyDownloadDiscarded } from "@/lib/download/discarded-downloads";
import { getErrorMessage } from "@/lib/errors";
import {
  modContentType,
  type AnalyticsAttempt,
  type AnalyticsOperations,
  type AnalyticsOutcome,
} from "@/lib/analytics/schema";
import type { DownloadableMod } from "@/types/mods";

/**
 * The rejection a second request for an in-flight mod gets. The first download
 * is still running and owns the mod's status, so a caller must not mark the mod
 * failed over it.
 */
export class DownloadAlreadyQueuedError extends Error {}

/**
 * The backend refused a cancel because the download's files are already going
 * into the game. Its own completion or error settles it, so a caller must not
 * mark it failed.
 */
export class DownloadInstallingError extends BaseError {
  readonly code = GenericErrorCode.RUNTIME_ERROR;
}

/**
 * The user stopped the download. The mod still counts as not downloaded, but
 * nothing went wrong, so a caller must not report an error.
 */
export class DownloadCancelledError extends BaseError {
  static readonly MESSAGE = "Download cancelled";
  readonly code = GenericErrorCode.RUNTIME_ERROR;

  constructor() {
    super(DownloadCancelledError.MESSAGE);
  }
}

/** The backend reports a running download it cancelled with the prefix. */
const CANCELLED_REPORTS = new Set([
  DownloadCancelledError.MESSAGE,
  `Download failed: ${DownloadCancelledError.MESSAGE}`,
]);

interface PendingDownload {
  mod: DownloadableMod;
  /** Names this request in the backend's events. */
  attemptId: string;
  attempt: AnalyticsAttempt<"mod_download">;
  quietCancels: number;
  /** False while the download waits in the backend's queue. */
  started: boolean;
  paused: boolean;
}
interface DownloadQueueDependencies {
  start: (
    properties: AnalyticsOperations["mod_download"]["start"],
  ) => AnalyticsAttempt<"mod_download">;
  queue: (mod: DownloadableMod, attemptId: string) => Promise<void>;
  cancel: (modId: string) => Promise<void>;
  duplicateMessage: () => string;
  onQueueError: (error: Error) => void;
  /** Unique across reloads: a reloaded window must not reuse an earlier attempt's id. */
  createAttemptId: () => string;
}

// One record per mod owns its callbacks and attempt. Backend events that settle
// a download also name the attempt, and only that attempt's record takes them.
export class DownloadQueue {
  private pending = new Map<string, PendingDownload>();
  constructor(private readonly dependencies: DownloadQueueDependencies) {}

  getMod(modId: string) {
    return this.pending.get(modId)?.mod;
  }
  /** The mod's pending download, if it is the attempt the event names. */
  getAttempt(modId: string, attemptId: string | null) {
    return this.attempt(modId, attemptId)?.mod;
  }
  start(modId: string, attemptId: string | null) {
    const entry = this.attempt(modId, attemptId);
    if (entry) entry.started = true;
    return entry?.mod;
  }
  /**
   * A resumed download goes back to the backend's queue, where it may wait
   * behind the download that started while it was paused.
   */
  requeue(modId: string) {
    const entry = this.pending.get(modId);
    if (entry) {
      entry.started = false;
      entry.paused = false;
    }
  }
  pause(modId: string) {
    const entry = this.pending.get(modId);
    if (entry) entry.paused = true;
  }
  /** Whether any download is running or waiting its turn. Paused ones can stay for days. */
  hasRunning() {
    return [...this.pending.values()].some(({ paused }) => !paused);
  }
  isStarted(modId: string) {
    return this.pending.get(modId)?.started === true;
  }
  clear() {
    this.pending.clear();
  }

  /**
   * Takes over a backend download a reloaded window lost track of, so the
   * attempt's own events settle the mod. The window that queued it already
   * started its analytics attempt.
   */
  adopt(mod: DownloadableMod, attemptId: string) {
    if (this.pending.has(mod.remoteId)) return;
    this.pending.set(mod.remoteId, {
      mod,
      attemptId,
      attempt: { finish: () => false },
      quietCancels: 0,
      started: true,
      paused: false,
    });
  }
  /** Drops an adopted download without settling it. */
  release(modId: string, attemptId: string) {
    if (this.attempt(modId, attemptId)) this.pending.delete(modId);
  }

  add(mod: DownloadableMod) {
    if (this.pending.has(mod.remoteId)) {
      mod.onError(
        new DownloadAlreadyQueuedError(this.dependencies.duplicateMessage()),
      );
      return;
    }
    const entry: PendingDownload = {
      mod,
      attemptId: this.dependencies.createAttemptId(),
      quietCancels: 0,
      attempt: this.dependencies.start({
        mod_id: mod.remoteId,
        entry_point: mod.analyticsEntryPoint ?? "other",
        operation_kind: mod.analyticsOperationKind ?? "download",
        file_count: mod.downloads?.length ?? 0,
        content_type: modContentType(mod),
      }),
      started: false,
      paused: false,
    };
    this.pending.set(mod.remoteId, entry);
    this.dependencies.queue(mod, entry.attemptId).catch((error) => {
      if (!this.settle(mod.remoteId, "failed", entry)) return;
      const failure =
        error instanceof Error ? error : new Error(getErrorMessage(error));
      this.dependencies.onQueueError(failure);
      mod.onError(failure);
    });
  }

  complete(modId: string, attemptId: string | null, path: string) {
    const entry = this.attempt(modId, attemptId);
    if (!entry) return;
    this.settle(modId, "completed", entry)?.onComplete(path);
  }

  fail(modId: string, attemptId: string | null, error: string) {
    const entry = this.attempt(modId, attemptId);
    if (!entry) return;
    const cancelled = CANCELLED_REPORTS.has(error);
    this.settle(modId, cancelled ? "cancelled" : "failed", entry)?.onError(
      cancelled ? new DownloadCancelledError() : new Error(error),
    );
  }

  /**
   * Quiet cancels skip completion/error callbacks and only reach
   * `onDownloadDiscarded`. Returns false if untracked.
   */
  async cancel(modId: string, notify = true) {
    const entry = this.pending.get(modId);
    if (entry && !notify) entry.quietCancels++;
    try {
      await this.dependencies.cancel(modId);
    } catch (error) {
      if (entry && !notify) entry.quietCancels--;
      throw error;
    }
    if (!entry) return false;
    // Completion may enqueue another request while the cancellation IPC is pending.
    this.settle(modId, "cancelled", entry)?.onError(
      new DownloadCancelledError(),
    );
    return true;
  }

  private attempt(modId: string, attemptId: string | null) {
    const entry = this.pending.get(modId);
    return entry?.attemptId === attemptId ? entry : undefined;
  }

  private settle(
    modId: string,
    outcome: AnalyticsOutcome,
    expected: PendingDownload,
  ) {
    if (this.pending.get(modId) !== expected) return;
    this.pending.delete(modId);
    expected.attempt.finish(outcome);
    if (expected.quietCancels > 0) {
      notifyDownloadDiscarded(modId);
      return;
    }
    return expected.mod;
  }
}
