import type { Logger } from "@deadlock-mods/logging";

// Sentry's default integrations report these errors as unhandled and decide
// whether the process exits, so these listeners only log. skipSentry keeps the
// logger from reporting them as handled errors, and an uncaughtException
// listener would stop Sentry from exiting.
export const registerProcessHandlers = (logger: Logger) => {
  process.on("unhandledRejection", (reason) => {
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
