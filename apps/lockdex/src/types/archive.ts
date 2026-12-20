export interface ExtractionBudget {
  /** Uncompressed bytes one archive may write to disk */
  maxBytes: number;
  maxFiles: number;
}

export interface ExtractionOptions {
  targetDir: string;
  /** Lowercase extensions with the dot, e.g. ".vpk"; omit to extract everything */
  fileExtensions?: string[];
  budget: ExtractionBudget;
  /** How long an extraction in a worker (rar, 7z) may run; zip skips the entries it does not extract without decompressing them */
  timeoutMs: number;
}

export interface ExtractionResult {
  errors: Array<{ file: string; error: string }>;
}

export interface TempDirResult {
  path: string;
  cleanup: () => Promise<void>;
  [Symbol.asyncDispose]: () => Promise<void>;
}

export interface ExtractionWorkerRequest extends ExtractionOptions {
  archivePath: string;
  /** The `Date.now()` at which `timeoutMs` passes, counted from when the host sent the request */
  deadline: number;
}

export type ExtractionWorkerResponse =
  | { ok: true; result: ExtractionResult }
  | { ok: false; error: string; failure: "budget" | "timeLimit" | "error" };

interface ExtractionWorkerChildProcess {
  pid: number;
  running: boolean;
}

export type ExtractionWorkerMessage =
  | ExtractionWorkerResponse
  | { childProcess: ExtractionWorkerChildProcess };
