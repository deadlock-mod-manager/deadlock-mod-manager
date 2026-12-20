import type { Options } from "@sentry/core";

export const sentryOptions = {
  tracesSampleRate: 0.01,
  // Streamed spans skip beforeSendTransaction and ignoreTransactions below.
  traceLifecycle: "static",
  // Sentry Local returns 204 but skips Bun envelopes without a content type.
  transportOptions: {
    headers: { "Content-Type": "application/x-sentry-envelope" },
  },
  // Sentry can collect omitted categories, including request bodies, by default.
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    urlQueryParams: false,
    httpBodies: [],
    databaseQueryData: false,
    genAI: { inputs: false, outputs: false },
  },
  // Redis commands outside a request or job become standalone transactions.
  beforeSendTransaction: (event) =>
    event.contexts?.trace?.op === "db" ? null : event,
  ignoreTransactions: [
    /\/health(\/\w+)?$/,
    /\/metrics$/,
    /^\/(?:api|rpc)\/healthCheck$/,
  ],
} satisfies Options;
