import type { Logger } from "@deadlock-mods/logging";
import type { Pool } from "pg";

/**
 * pg emits the errors of idle pooled connections (a Postgres restart or
 * failover) on the pool, and an unhandled "error" event crashes the process.
 * The pool drops the broken connection and opens a new one on the next query.
 *
 * A connection a transaction holds still crashes the process: drizzle 0.45
 * never releases a client whose BEGIN failed, so surviving would leak it.
 */
export const logIdleConnectionErrors = (pool: Pool, logger: Logger): void => {
  pool.on("error", (error) => {
    logger.withError(error).warn("Idle database connection closed");
  });
};
