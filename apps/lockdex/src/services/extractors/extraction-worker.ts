import { setTimeout as sleep } from "node:timers/promises";
import { ExtractionError } from "@deadlock-mods/common";
import { logger } from "@/lib/logger";
import type {
  ExtractionOptions,
  ExtractionResult,
  ExtractionWorkerMessage,
  ExtractionWorkerRequest,
} from "@/types/archive";
import { ArchiveExtractor } from "../archive";
import {
  ExtractionBudgetExceededError,
  ExtractionTimeLimitError,
} from "./extraction-budget";

const WORKER_ANSWER_GRACE_MS = 2000;
const CHILD_EXIT_TIMEOUT_MS = 5000;
const CHILD_EXIT_POLL_MS = 50;

const isNoSuchProcess = (error: Error) =>
  "code" in error && error.code === "ESRCH";

const killChild = (pid: number): void => {
  try {
    process.kill(pid, "SIGKILL");
  } catch (error) {
    if (error instanceof Error && isNoSuchProcess(error)) return;
    logger
      .withError(error)
      .withMetadata({ pid })
      .error("Could not stop an extraction process");
  }
};

/**
 * Terminating a worker leaves the processes it spawned running, so the ones
 * it reported and has not seen exit are killed, and their exit reports awaited.
 */
const stopChildProcesses = async (pids: Set<number>): Promise<void> => {
  if (pids.size === 0) return;
  for (const pid of pids) killChild(pid);
  const giveUpAt = performance.now() + CHILD_EXIT_TIMEOUT_MS;
  while (pids.size > 0) {
    if (performance.now() >= giveUpAt) {
      logger
        .withMetadata({ pids: [...pids] })
        .error("Extraction processes outlived their worker");
      return;
    }
    await sleep(CHILD_EXIT_POLL_MS);
  }
};

const extractInWorker = async (
  workerUrl: URL,
  archivePath: string,
  options: ExtractionOptions,
): Promise<ExtractionResult> => {
  const worker = new Worker(workerUrl.href);
  const request: ExtractionWorkerRequest = {
    archivePath,
    ...options,
    deadline: Date.now() + options.timeoutMs,
  };
  const childProcesses = new Set<number>();
  const outcome = Promise.withResolvers<ExtractionResult>();
  const timeLimit = setTimeout(() => {
    outcome.reject(
      new ExtractionTimeLimitError(
        `Extraction passed its time limit of ${request.timeoutMs} ms`,
      ),
    );
  }, request.timeoutMs + WORKER_ANSWER_GRACE_MS);

  worker.addEventListener(
    "message",
    (event: MessageEvent<ExtractionWorkerMessage>) => {
      if ("childProcess" in event.data) {
        const { pid, running } = event.data.childProcess;
        if (running) childProcesses.add(pid);
        else childProcesses.delete(pid);
      } else if (event.data.ok) {
        outcome.resolve(event.data.result);
      } else if (event.data.failure === "budget") {
        outcome.reject(new ExtractionBudgetExceededError(event.data.error));
      } else if (event.data.failure === "timeLimit") {
        outcome.reject(new ExtractionTimeLimitError(event.data.error));
      } else {
        outcome.reject(new ExtractionError(event.data.error));
      }
    },
  );
  worker.addEventListener("error", (event) => {
    outcome.reject(new ExtractionError(event.message));
  });

  try {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Worker, not a window
    worker.postMessage(request);
    return await outcome.promise;
  } finally {
    clearTimeout(timeLimit);
    await stopChildProcesses(childProcesses);
    worker.terminate();
  }
};

/** Extracts each archive in its own short-lived worker running the script at `workerUrl`. */
export class WorkerExtractor extends ArchiveExtractor {
  private readonly extensions: string[];
  private readonly workerUrl: URL;

  constructor(extensions: string[], workerUrl: URL) {
    super(logger);
    this.extensions = extensions;
    this.workerUrl = workerUrl;
  }

  getSupportedExtensions(): string[] {
    return this.extensions;
  }

  async extractAll(
    archivePath: string,
    options: ExtractionOptions,
  ): Promise<ExtractionResult> {
    return extractInWorker(this.workerUrl, archivePath, options);
  }
}
