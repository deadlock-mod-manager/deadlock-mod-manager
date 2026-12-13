import { close } from "@sentry/core";

export const SHUTDOWN_STEP_MS = 2000;

/** Exits once Sentry has sent its queued events, which process.exit would drop. */
export const exitProcess = async (code: 0 | 1): Promise<never> => {
  try {
    await close(SHUTDOWN_STEP_MS);
  } finally {
    process.exit(code);
  }
};
