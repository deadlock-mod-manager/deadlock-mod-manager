import { afterAll, expect, it } from "bun:test";
import * as Sentry from "@sentry/bun";
import { createTransport } from "@sentry/core";
import { sentryOptions } from "./sentry";

// Runs the real Bun.serve integration, so a Sentry upgrade that starts
// copying request data into a new field fails here.
const MARKER = "LEAKED-SECRET";
const sent: string[] = [];

Sentry.init({
  dsn: "http://public@127.0.0.1/1",
  tracesSampleRate: 1,
  ...sentryOptions,
  transport: (options) =>
    createTransport(options, async ({ body }) => {
      sent.push(
        typeof body === "string" ? body : new TextDecoder().decode(body),
      );
      return { statusCode: 200 };
    }),
});

const server = Bun.serve({
  port: 0,
  fetch(request) {
    if (new URL(request.url).pathname === "/fail") {
      Sentry.captureException(new Error("request failed"));
      return new Response("failed", { status: 500 });
    }
    return Response.redirect(`/next?code=${MARKER}`, 302);
  },
});

afterAll(() => server.stop(true));

it("keeps request headers, cookies and query strings out of Sentry", async () => {
  const headers = {
    authorization: `Bearer ${MARKER}`,
    cookie: `better-auth.session_token=${MARKER}`,
    referer: `http://app/?code=${MARKER}`,
  };
  for (const path of ["/ok", "/fail"]) {
    await fetch(`${server.url}${path.slice(1)}?state=${MARKER}`, {
      headers,
      redirect: "manual",
    });
  }
  expect(await Sentry.flush(2000)).toBe(true);

  const payload = sent.join("\n");
  expect(payload).toContain("request failed");
  expect(payload).toContain('"type":"transaction"');
  expect(payload).not.toContain(MARKER);
});
