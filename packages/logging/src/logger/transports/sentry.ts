import {
  LoggerlessTransport,
  type LogLayerTransportParams,
  LogLevel,
} from "@loglayer/transport";
import type { SeverityLevel } from "@sentry/node";
import * as Sentry from "@sentry/node";
import { omit } from "lodash";
import { deserializeError, serializeError } from "serialize-error";

export class SentryTransport extends LoggerlessTransport {
  shipToLogger({
    logLevel,
    messages,
    data,
    hasData,
    error,
  }: LogLayerTransportParams) {
    if (![LogLevel.fatal, LogLevel.error].includes(logLevel as LogLevel)) {
      return messages;
    }
    Sentry.withScope((scope) => {
      const metadata = hasData && data ? data : {};

      scope.setLevel(logLevel as SeverityLevel);
      scope.setContext("metadata", omit(metadata, "error", "data"));

      if ("userId" in metadata) {
        scope.setUser({ id: metadata.userId });
      }

      if (error && !("skipSentry" in metadata)) {
        // Uses the app's Sentry client, so apps must share this @sentry/node version.
        // The original Error lets Sentry skip one it has already captured.
        Sentry.captureException(
          error instanceof Error
            ? error
            : deserializeError(serializeError(error)),
        );
      }
    });

    return messages;
  }
}
