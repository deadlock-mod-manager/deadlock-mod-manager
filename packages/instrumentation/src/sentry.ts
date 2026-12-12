import type { Options } from "@sentry/core";

/** Sentry options shared by the services that run on @sentry/bun. */
export const sentryOptions = {
  // With Sentry's defaults the Bun.serve integration sends each request's
  // headers, cookies and query string: bearer tokens, session cookies, OAuth
  // codes and Steam OpenID assertions. Once `dataCollection` is set, an
  // omitted field falls back to a permissive default (request bodies, user
  // info), hence the full list.
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    urlQueryParams: false,
    httpBodies: [],
    databaseQueryData: false,
    genAI: { inputs: false, outputs: false },
  },
  // Sentry's Redis integration starts spans without a parent, so a command run
  // outside a request or job arrives as a transaction of its own.
  beforeSendTransaction: (event) =>
    event.contexts?.trace?.op === "db" ? null : event,
  // Health and metrics probes would outnumber real traffic.
  ignoreTransactions: [/\/health(\/\w+)?$/, /\/metrics$/],
} satisfies Pick<
  Options,
  "dataCollection" | "beforeSendTransaction" | "ignoreTransactions"
>;
