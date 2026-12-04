import { WorkerExtractor } from "./extraction-worker";

/**
 * The worker measures what 7-Zip writes while it runs, which must not wait
 * for VPK hashing: that blocks the main thread for seconds at a time.
 */
export const sevenZipExtractor = new WorkerExtractor(
  [".7z", ".zip", ".tar", ".gz", ".bz2", ".xz"],
  new URL("./7z-worker.ts", import.meta.url),
);
