import { env } from "./env";
import { Semaphore } from "./semaphore";

/** Extraction and VPK hashing hold archive data in memory; every processor shares these slots. */
export const processingSlots = new Semaphore(
  env.LOCKDEX_PROCESSING_CONCURRENCY,
);
