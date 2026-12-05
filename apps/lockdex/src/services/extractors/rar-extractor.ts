import { WorkerExtractor } from "./extraction-worker";

/**
 * node-unrar-js extracts synchronously on one process-wide WASM instance
 * whose heap never shrinks, so each archive gets its own short-lived worker.
 */
export const rarExtractor = new WorkerExtractor(
  [".rar"],
  new URL("./rar-worker.ts", import.meta.url),
);
