import { afterEach, expect, it } from "bun:test";
import {
  type AppEnv,
  createAppLogger,
  createLoggerContext,
  createMockLogger,
  createObservabilityStack,
  createWideEventContext,
  type WideEvent,
} from "@deadlock-mods/logging";
import * as Sentry from "@sentry/bun";
import { type BetterAuthPlugin, betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import {
  APIError,
  createAuthEndpoint,
  createAuthMiddleware,
} from "better-auth/api";
import { Hono } from "hono";
import { z } from "zod";
import { errorReportingOptions, withErrorReporting } from "./error-reporting";

const wideEventContext = createWideEventContext();
const authOptions = {
  baseURL: "http://localhost:3004",
  secret: "test-secret-that-is-at-least-32-characters",
};

const failingEndpoints = {
  id: "failing-endpoints",
  endpoints: {
    serverError: createAuthEndpoint(
      "/test/server-error",
      { method: "GET" },
      async () => {
        throw new APIError("INTERNAL_SERVER_ERROR", {
          message: "server failed",
        });
      },
    ),
    wrappedError: createAuthEndpoint(
      "/test/wrapped-error",
      { method: "GET" },
      async () => {
        throw new APIError("INTERNAL_SERVER_ERROR", {
          message: "failed to get session",
          cause: new Error("query failed"),
        });
      },
    ),
    clientError: createAuthEndpoint(
      "/test/client-error",
      { method: "GET" },
      async () => {
        throw new APIError("BAD_REQUEST");
      },
    ),
    crash: createAuthEndpoint("/test/crash", { method: "GET" }, async () => {
      throw new Error("database down");
    }),
    // A server-side parse of provider or database data, not client input.
    badData: createAuthEndpoint("/test/bad-data", { method: "GET" }, async () =>
      z.object({ id: z.string() }).parse({}),
    ),
    afterHookError: createAuthEndpoint(
      "/test/after-hook-error",
      { method: "GET" },
      async () => ({ ok: true }),
    ),
    beforeHookError: createAuthEndpoint(
      "/test/before-hook-error",
      { method: "GET" },
      async () => ({ ok: true }),
    ),
  },
  hooks: {
    before: [
      {
        matcher: (ctx) => ctx.path === "/test/before-hook-error",
        handler: createAuthMiddleware(async () => {
          throw new APIError("INTERNAL_SERVER_ERROR", {
            message: "before hook failed",
          });
        }),
      },
    ],
    // Plugins such as oauth-provider can turn a response into a 5xx in their
    // own after hook, as it does after sign-in.
    after: [
      {
        matcher: (ctx) => ctx.path === "/test/after-hook-error",
        handler: createAuthMiddleware(async () => {
          throw new APIError("INTERNAL_SERVER_ERROR", {
            message: "after hook failed",
          });
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;

/** Each Sentry event as its exceptions' messages, linked causes first. */
const captureSentry = () => {
  const sent: string[][] = [];
  Sentry.init({
    dsn: "http://public@127.0.0.1/1",
    // Only linked errors, so that the default dedupe can't hide a second event.
    defaultIntegrations: false,
    integrations: [Sentry.linkedErrorsIntegration()],
    beforeSend(event) {
      sent.push(
        event.exception?.values?.map((value) => value.value ?? "") ?? [],
      );
      return null;
    },
  });
  return sent;
};

afterEach(async () => {
  await Sentry.close();
});

it("records each Better Auth server error once", async () => {
  const auth = betterAuth({
    ...authOptions,
    database: memoryAdapter({}),
    ...errorReportingOptions(createMockLogger(), wideEventContext),
    plugins: withErrorReporting(wideEventContext, [failingEndpoints]),
  });
  const recorded: string[] = [];
  const request = (path: string) => {
    const wide: WideEvent = {
      set() {},
      merge() {},
      emit() {},
      fail(error) {
        recorded.push(`${path}: ${String(error)}`);
      },
    };
    return wideEventContext.run(wide, () =>
      auth.handler(new Request(`http://localhost:3004/api/auth${path}`)),
    );
  };

  expect((await request("/test/server-error")).status).toBe(500);
  expect((await request("/test/wrapped-error")).status).toBe(500);
  expect((await request("/test/client-error")).status).toBe(400);
  expect((await request("/test/crash")).status).toBe(500);
  expect((await request("/test/bad-data")).status).toBe(500);
  expect((await request("/test/after-hook-error")).status).toBe(500);
  expect((await request("/test/before-hook-error")).status).toBe(500);
  expect(recorded).toEqual([
    "/test/server-error: APIError: server failed",
    "/test/wrapped-error: APIError: failed to get session",
    "/test/crash: Error: database down",
    expect.stringMatching(/^\/test\/bad-data: .*invalid_type/s),
    "/test/after-hook-error: APIError: after hook failed",
    "/test/before-hook-error: APIError: before hook failed",
  ]);
});

it("keeps Better Auth's own logs out of Sentry", async () => {
  const sent = captureSentry();
  // createLogger disables logging when NODE_ENV is "test", which bun test sets.
  const logger = createAppLogger({ app: "test", options: { enabled: true } });
  const log = errorReportingOptions(logger, wideEventContext).logger?.log;
  if (!log) throw new Error("errorReportingOptions sets no logger");

  log("error", "Unable to query the database", new Error("db down"));
  log("error", new Error("passed as the message"));
  await Sentry.flush();

  expect(sent).toEqual([]);
});

it("reports a failing Better Auth request once, with its cause", async () => {
  const sent = captureSentry();
  const logger = createAppLogger({ app: "test", options: { enabled: true } });
  const requestWideEvents = createWideEventContext();
  const auth = betterAuth({
    ...authOptions,
    database: memoryAdapter({}),
    ...errorReportingOptions(logger, requestWideEvents),
    plugins: withErrorReporting(requestWideEvents, [
      {
        id: "logged-failure",
        endpoints: {
          // As get-session does: log the error, then answer with a 5xx.
          loggedFailure: createAuthEndpoint(
            "/test/logged-failure",
            { method: "GET" },
            async (ctx) => {
              const error = new Error("db down");
              ctx.context.logger.error("Failed to get session", error);
              throw new APIError("INTERNAL_SERVER_ERROR", {
                message: "Failed to get session",
                cause: error,
              });
            },
          ),
        },
      } satisfies BetterAuthPlugin,
    ]),
  });
  const observability = createObservabilityStack({
    logger,
    loggerContext: createLoggerContext(),
    wideEventContext: requestWideEvents,
  });
  const app = new Hono<AppEnv>();
  app.use("*", observability.loggerContextMiddleware);
  app.use("*", observability.requestLogger);
  app.onError(observability.onError);
  app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));

  expect((await app.request("/api/auth/test/logged-failure")).status).toBe(500);
  await Sentry.flush();

  expect(sent).toEqual([["db down", "Failed to get session"]]);
});
