import { afterEach, expect, test } from "bun:test";
import * as Sentry from "@sentry/node";
import type { ErrorEvent } from "@sentry/node";
import { createAppLogger } from "../index";

const sentEvents: ErrorEvent[] = [];

afterEach(async () => {
  sentEvents.length = 0;
  await Sentry.close();
});

test("reports logged errors once unless skipSentry is set, even from a logger created before Sentry.init", async () => {
  // createLogger disables logging when NODE_ENV is "test", which bun test sets.
  const logger = createAppLogger({ app: "test", options: { enabled: true } });
  Sentry.init({
    dsn: "http://public@127.0.0.1/1",
    defaultIntegrations: false,
    beforeSend(event) {
      sentEvents.push(event);
      return null;
    },
  });

  logger
    .withError(new Error("logged"))
    .withMetadata({ jobId: 7 })
    .fatal("Failed");
  const captured = new Error("captured first");
  Sentry.captureException(captured);
  logger.withError(captured).error("Failed after capture");
  logger
    .withError(new Error("skipped"))
    .withMetadata({ skipSentry: true })
    .error("Logged only");
  logger
    .withError(new Error("not skipped"))
    .withMetadata({ skipSentry: false })
    .error("Reported");
  await Sentry.flush();

  expect(
    sentEvents.map((event) => ({
      value: event.exception?.values?.[0]?.value,
      level: event.level,
      jobId: event.contexts?.metadata?.jobId,
    })),
  ).toEqual([
    { value: "logged", level: "fatal", jobId: 7 },
    { value: "captured first", level: "error", jobId: undefined },
    { value: "not skipped", level: "error", jobId: undefined },
  ]);
});
