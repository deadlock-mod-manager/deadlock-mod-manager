import { close } from "@sentry/core";

/** How long one shutdown step, such as sending queued telemetry, may take. */
export const SHUTDOWN_STEP_MS = 2000;

/**
 * Exits once Sentry has sent its queued events, which process.exit would
 * drop. Sentry waits up to SHUTDOWN_STEP_MS for events still being processed
 * and as long again for its transport.
 */
export const exitProcess = async (code: 0 | 1): Promise<never> => {
  try {
    await close(SHUTDOWN_STEP_MS);
  } finally {
    process.exit(code);
  }
};
