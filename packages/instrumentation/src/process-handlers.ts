import type { Logger } from "@deadlock-mods/logging";

// Sentry reports these as unhandled. A second uncaughtException listener
// would prevent Sentry from exiting after it sends the event.
export const registerProcessHandlers = (
  logger: Logger,
  onUnhandledRejection?: () => void,
) => {
  process.on("unhandledRejection", (reason) => {
    onUnhandledRejection?.();
    if (reason instanceof Error) {
      logger
        .withMetadata({ skipSentry: true })
        .withError(reason)
        .error("Unhandled promise rejection");
      return;
    }

    logger
      .withMetadata({ reason: String(reason) })
      .error("Unhandled promise rejection");
  });

  process.on("uncaughtExceptionMonitor", (error) => {
    logger
      .withMetadata({ skipSentry: true })
      .withError(error)
      .fatal("Uncaught exception");
  });
};
