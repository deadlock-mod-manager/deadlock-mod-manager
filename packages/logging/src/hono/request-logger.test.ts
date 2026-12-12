import { afterEach, expect, test } from "bun:test";
import * as Sentry from "@sentry/bun";
import type { ErrorEvent } from "@sentry/bun";
import { Hono } from "hono";
import {
  createAppLogger,
  createLoggerContext,
  createWideEventContext,
} from "../logger";
import type { AppEnv } from "./app-env";
import { createObservabilityStack } from "./observability";

const sentEvents: ErrorEvent[] = [];

afterEach(async () => {
  sentEvents.length = 0;
  await Sentry.close();
});

test("reports each 5xx request once, including errors a framework turns into a response", async () => {
  Sentry.init({
    dsn: "http://public@127.0.0.1/1",
    defaultIntegrations: false,
    beforeSend(event) {
      sentEvents.push(event);
      return null;
    },
  });
  // createLogger disables logging when NODE_ENV is "test", which bun test sets.
  const logger = createAppLogger({ app: "test", options: { enabled: true } });
  const wideEventContext = createWideEventContext();
  const observability = createObservabilityStack({
    logger,
    loggerContext: createLoggerContext(),
    wideEventContext,
  });

  const app = new Hono<AppEnv>();
  app.use("*", observability.loggerContextMiddleware);
  app.use("*", observability.requestLogger);
  app.onError(observability.onError);
  app.get("/route-error", () => {
    throw new Error("route failed");
  });
  // oRPC and Better Auth catch errors and return a response themselves.
  app.get("/framework-error", (c) => {
    wideEventContext.get()?.fail(new Error("framework failed"));
    return c.text("Internal server error", 500);
  });
  // A request that handles an error and still responds, as createReport does.
  app.get("/handled-error", (c) => {
    wideEventContext.get()?.fail(new Error("handled failure"));
    return c.json({ status: "error" });
  });
  app.get("/not-found", (c) => c.text("Not found", 404));

  for (const path of [
    "/route-error",
    "/framework-error",
    "/handled-error",
    "/not-found",
  ]) {
    await app.request(path);
  }
  await Sentry.flush();

  expect(
    sentEvents.map((event) => ({
      value: event.exception?.values?.[0]?.value,
      status: event.contexts?.metadata?.status_code,
      outcome: event.contexts?.metadata?.outcome,
    })),
  ).toEqual([
    { value: "route failed", status: 500, outcome: "error" },
    { value: "framework failed", status: 500, outcome: "error" },
    { value: "handled failure", status: 200, outcome: "error" },
  ]);
});
