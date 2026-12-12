import { afterAll, expect, it } from "bun:test";
import { SHUTDOWN_STEP_MS } from "./exit";

const received: string[] = [];
const receiver = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    received.push(await request.text());
    return new Response(null, { status: 204 });
  },
});
const unresponsive = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: () => new Promise<Response>(() => {}),
});

afterAll(() => {
  receiver.stop(true);
  unresponsive.stop(true);
});

const captureAndExit = (receiverUrl: URL) =>
  Bun.spawn(
    [
      process.execPath,
      "-e",
      `
        import * as Sentry from "@sentry/bun";
        import { exitProcess } from "./exit";
        Sentry.init({ dsn: "http://public@${receiverUrl.host}/1" });
        Sentry.captureException(new Error("failed right before exit"));
        await exitProcess(1);
      `,
    ],
    { cwd: import.meta.dir },
  );

it("sends a queued error before the process exits", async () => {
  expect(await captureAndExit(receiver.url).exited).toBe(1);
  expect(
    received.filter((body) => body.includes("failed right before exit")),
  ).toHaveLength(1);
});

it("exits when Sentry never answers", async () => {
  const started = performance.now();

  expect(await captureAndExit(unresponsive.url).exited).toBe(1);
  // Sentry waits up to the limit for processing and again for its transport.
  expect(performance.now() - started).toBeLessThan(3 * SHUTDOWN_STEP_MS);
}, 10_000);
