import { strict as assert } from "node:assert";
import * as Sentry from "@sentry/node";
import { version } from "../../package.json";
import { logger } from "../../src/lib/logger";

const client = Sentry.getClient();
assert(client);
const events: Sentry.Event[] = [];
client.addEventProcessor((event) => {
  events.push(event);
  return null;
});

logger.withError(new Error("handled")).error("Operation failed");
logger
  .withMetadata({ skipSentry: true })
  .withError(new Error("unhandled"))
  .fatal("Process failed");
await Sentry.flush(2000);
assert.equal(events.length, 1);
assert.equal(events[0].exception?.values?.[0]?.value, "handled");
assert.equal(events[0].release, "bot@" + version + "+0123456789ab");
assert.equal(events[0].tags?.revision, process.env.COMMIT_SHA);
