import type { ChildProcess } from "node:child_process";
// The extraction workers load this module for every archive, and the
// package's main entry pulls in the cache and database clients
import {
  ExtractionError,
  toErrorMessage,
} from "@deadlock-mods/common/client-errors";
import type {
  ExtractionBudget,
  ExtractionWorkerMessage,
  ExtractionWorkerRequest,
  ExtractionWorkerResponse,
} from "../../types/archive";

declare var self: Worker;

const MEBIBYTE = 1024 * 1024;

export class ExtractionBudgetExceededError extends ExtractionError {
  /** The message without the class prefix, as stored for moderators */
  readonly reason: string;

  constructor(reason: string) {
    super(reason);
    this.reason = reason;
  }
}

export class ExtractionTimeLimitError extends ExtractionError {}

/** Throws ExtractionBudgetExceededError once the files or bytes added to it pass the budget. */
export class ExtractionBudgetMeter {
  private readonly budget: ExtractionBudget;
  private files = 0;
  private bytes = 0;

  constructor(budget: ExtractionBudget) {
    this.budget = budget;
  }

  addFile(): void {
    this.files += 1;
    if (this.files > this.budget.maxFiles) {
      throw new ExtractionBudgetExceededError(
        `Archive exceeds the extraction budget of ${this.budget.maxFiles} files`,
      );
    }
  }

  addBytes(byteCount: number): void {
    this.bytes += byteCount;
    if (this.bytes > this.budget.maxBytes) {
      throw new ExtractionBudgetExceededError(
        `Archive exceeds the extraction budget of ${Math.round(this.budget.maxBytes / MEBIBYTE)} MiB`,
      );
    }
  }
}

const postToHost = (message: ExtractionWorkerMessage): void => {
  postMessage(message);
};

/** Tells the host about a process this worker started, so the host can stop it if the worker does not answer in time. */
export const reportChildProcess = (child: ChildProcess): void => {
  const { pid } = child;
  if (pid === undefined) return;
  postToHost({ childProcess: { pid, running: true } });
  child.once("exit", () => {
    postToHost({ childProcess: { pid, running: false } });
  });
};

/** Answers the request an extraction worker receives with what `extract` returns or throws. */
export const serveExtraction = (
  extract: (
    request: ExtractionWorkerRequest,
  ) => Promise<ExtractionWorkerResponse>,
  describeError: (error: Error) => string = toErrorMessage,
): void => {
  self.addEventListener(
    "message",
    async (event: MessageEvent<ExtractionWorkerRequest>) => {
      let response: ExtractionWorkerResponse;
      try {
        response = await extract(event.data);
      } catch (error) {
        response =
          error instanceof ExtractionBudgetExceededError
            ? { ok: false, error: error.reason, failure: "budget" }
            : {
                ok: false,
                error:
                  error instanceof Error ? describeError(error) : String(error),
                failure: "error",
              };
      }
      postToHost(response);
    },
  );
};
