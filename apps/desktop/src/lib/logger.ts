import {
  debug,
  error,
  info,
  trace,
  warn,
  type LogOptions,
} from "@tauri-apps/plugin-log";
import { BlankTransport, ConsoleTransport, LogLayer, LogLevel } from "loglayer";
import { serializeError } from "serialize-error";
import { z } from "zod";

const errorSummarySchema = z.union([
  z.string(),
  z
    .object({
      kind: z.string().optional().catch(undefined),
      name: z.string().optional(),
      message: z.string().optional(),
    })
    .transform(({ kind, name, message }) => {
      const type = kind ?? name ?? "Error";
      return message ? `${type}: ${message}` : type;
    }),
]);

const logText = (text: string) =>
  text
    .replaceAll(/(?:https?:\/\/|\/(?:api\/)?v\d+\/)\S+/gi, (match) => {
      const closing = match.endsWith(")") ? ")" : "";
      const target = closing ? match.slice(0, -1) : match;
      if (target.startsWith("/")) return target.split(/[?#]/, 1)[0] + closing;
      const url = URL.parse(target);
      return url ? url.origin + url.pathname + closing : "[invalid URL]";
    })
    .replaceAll(/\/players\/\d+\b/g, "/players/:id")
    .replaceAll(/(\/steam\/(?:personas|vanity)\/)[\w-]+/g, "$1:id")
    .replaceAll(/[\r\n]/g, " ");

const summarizeError = <T>(value: T): string => {
  if (value == null) return "";
  const parsed = errorSummarySchema.safeParse(value);
  const summary = parsed.success ? logText(parsed.data) : "";
  return summary.length > 2048 ? `${summary.slice(0, 2047)}…` : summary;
};

// Only forward diagnostic fields. Other metadata can include headers, file
// paths, response bodies and entire manifests.
const logFields = new Set([
  "module",
  "operation",
  "action",
  "method",
  "status",
  "durationMs",
  "mod",
  "modId",
  "remoteId",
  "profileId",
  "attemptId",
  "heroKey",
  "reason",
  "retryAfterSecs",
  "runtimeMode",
  "storageReady",
  "version",
  "count",
  "files",
  "revision",
  "enabledCount",
  "vpkCount",
  "restoredCount",
  "repairedCount",
  "forgottenCount",
  "placeholderCount",
]);

const logScalar = z.union([z.string(), z.boolean(), z.number()]);

const serializeKeyValues = <T>(data: Record<string, T>) => {
  const result: NonNullable<LogOptions["keyValues"]> = {};
  for (const [key, value] of Object.entries(data)) {
    if (key === "error") {
      result[key] = summarizeError(value);
    } else if (logFields.has(key)) {
      const scalar = logScalar.safeParse(value);
      if (scalar.success) {
        result[key] = logText(String(scalar.data)).slice(0, 160);
      }
    }
  }
  return result;
};

const logger = new LogLayer({
  errorFieldName: "error",
  copyMsgOnOnlyError: false,
  errorFieldInMetadata: false,
  errorSerializer: serializeError,
  transport: [
    new ConsoleTransport({
      logger: console,
    }),
    new BlankTransport({
      shipToLogger: ({ logLevel, messages, data, hasData }) => {
        if (
          typeof window === "undefined" ||
          !("__TAURI_INTERNALS__" in window)
        ) {
          return messages;
        }

        const keyValues =
          data && hasData ? serializeKeyValues(data) : undefined;
        const message = [logText(messages.join(" ").trim()), keyValues?.error]
          .filter(Boolean)
          .join(" ");
        const options = { keyValues };
        switch (logLevel) {
          case LogLevel.debug:
            debug(message, options);
            break;
          case LogLevel.error:
            error(message, options);
            break;
          case LogLevel.info:
            info(message, options);
            break;
          case LogLevel.trace:
            trace(message, options);
            break;
          case LogLevel.warn:
            warn(message, options);
            break;
        }
        return messages;
      },
    }),
  ],
});

export const createLogger = (name: string) => {
  return logger.child().withContext({
    module: name,
  });
};

export default logger;
