import {
  LoggerlessTransport,
  type LogLayerTransportParams,
  LogLevel,
} from "@loglayer/transport";
import * as Sentry from "@sentry/core";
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
    const metadata = hasData && data ? data : {};
    if (
      !error ||
      metadata.skipSentry === true ||
      (logLevel !== LogLevel.error && logLevel !== LogLevel.fatal)
    ) {
      return messages;
    }

    Sentry.withScope((scope) => {
      scope.setLevel(logLevel);
      scope.setContext("metadata", omit(metadata, "error", "data"));

      if ("userId" in metadata) {
        scope.setUser({ id: metadata.userId });
      }

      // The original Error lets Sentry skip one it has already captured.
      Sentry.captureException(
        error instanceof Error
          ? error
          : deserializeError(serializeError(error)),
      );
    });

    return messages;
  }
}
