import { ExtractionError } from "@deadlock-mods/common";
import { logger } from "@/lib/logger";
import type {
  ExtractionOptions,
  ExtractionResult,
  ExtractionWorkerRequest,
  ExtractionWorkerResponse,
} from "@/types/archive";
import { ArchiveExtractor } from "../archive";
import {
  ExtractionBudgetExceededError,
  ExtractionTimeLimitError,
} from "./extraction-budget";

// A worker stops what it started (the 7-Zip process) at the time limit and
// answers; terminating it before that would leave the process running
const WORKER_ANSWER_GRACE_MS = 2000;

const extractInWorker = async (
  workerUrl: URL,
  request: ExtractionWorkerRequest,
): Promise<ExtractionResult> => {
  const worker = new Worker(workerUrl.href);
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
    (event: MessageEvent<ExtractionWorkerResponse>) => {
      if (event.data.ok) {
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
    return extractInWorker(this.workerUrl, { archivePath, ...options });
  }
}
