import { afterEach, expect, it } from "bun:test";
import {
  createAppLogger,
  createMockLogger,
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
import { withErrorReporting } from "./error-reporting";

const wideEventContext = createWideEventContext();

const okEndpoint = (path: string) =>
  createAuthEndpoint(path, { method: "GET" }, async () => ({ ok: true }));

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
    afterHookError: okEndpoint("/test/after-hook-error"),
    beforeHookError: okEndpoint("/test/before-hook-error"),
    beforeHookClientError: okEndpoint("/test/before-hook-client-error"),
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
      {
        matcher: (ctx) => ctx.path === "/test/before-hook-client-error",
        handler: createAuthMiddleware(async () => {
          throw new APIError("FORBIDDEN");
        }),
      },
    ],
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

afterEach(async () => {
  await Sentry.close();
});

it("records each Better Auth server error once", async () => {
  const auth = betterAuth({
    baseURL: "http://localhost:3004",
    secret: "test-secret-that-is-at-least-32-characters",
    database: memoryAdapter({}),
    ...withErrorReporting(createMockLogger(), wideEventContext, [
      failingEndpoints,
    ]),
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
  expect((await request("/test/client-error")).status).toBe(400);
  expect((await request("/test/crash")).status).toBe(500);
  expect((await request("/test/after-hook-error")).status).toBe(500);
  expect((await request("/test/before-hook-error")).status).toBe(500);
  expect((await request("/test/before-hook-client-error")).status).toBe(403);
  expect(recorded).toEqual([
    "/test/server-error: APIError: server failed",
    "/test/crash: Error: database down",
    "/test/after-hook-error: APIError: after hook failed",
    "/test/before-hook-error: APIError: before hook failed",
  ]);
});

it("keeps Better Auth's own logs out of Sentry", async () => {
  const sent: Sentry.ErrorEvent[] = [];
  Sentry.init({
    dsn: "http://public@127.0.0.1/1",
    defaultIntegrations: false,
    beforeSend(event) {
      sent.push(event);
      return null;
    },
  });
  // createLogger disables logging when NODE_ENV is "test", which bun test sets.
  const logger = createAppLogger({ app: "test", options: { enabled: true } });
  const log = withErrorReporting(logger, wideEventContext, []).logger?.log;
  if (!log) throw new Error("withErrorReporting sets no logger");

  log("error", "Unable to query the database", new Error("db down"));
  await Sentry.flush();

  expect(sent).toEqual([]);
});
