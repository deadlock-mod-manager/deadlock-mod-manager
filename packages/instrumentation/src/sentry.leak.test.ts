import { afterAll, afterEach, expect, it } from "bun:test";
import * as Sentry from "@sentry/bun";
import { sentryOptions } from "./sentry";

const MARKER = "LEAKED-SECRET";
const sent: { contentType: string | null; body: string }[] = [];

// Start the receiver before Sentry instruments Bun.serve so it cannot trace itself.
const receiver = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    sent.push({
      contentType: request.headers.get("content-type"),
      body: await request.text(),
    });
    return new Response(null, { status: 204 });
  },
});

Sentry.init({
  dsn: `http://public@127.0.0.1:${receiver.port}/1`,
  ...sentryOptions,
  tracesSampleRate: 1,
});

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    if (new URL(request.url).pathname === "/fail") {
      Sentry.captureException(new Error("request failed"));
      return new Response("failed", { status: 500 });
    }
    // Sentry drops 302 transactions before they reach the transport.
    return new Response(null, {
      status: 201,
      headers: {
        location: `/next?code=${MARKER}`,
        "set-cookie": `session=${MARKER}`,
      },
    });
  },
});

afterEach(() => {
  sent.length = 0;
});

afterAll(async () => {
  await server.stop(true);
  await Sentry.close();
  await receiver.stop(true);
});

it("keeps request and response secrets out of Sentry", async () => {
  const headers = {
    authorization: `Bearer ${MARKER}`,
    cookie: `better-auth.session_token=${MARKER}`,
    referer: `http://app/?code=${MARKER}`,
  };
  for (const path of ["/ok", "/fail"]) {
    await fetch(new URL(`${path}?state=${MARKER}`, server.url), {
      headers,
      method: "POST",
      body: MARKER,
    });
  }
  await Sentry.flush();

  const payload = sent.map(({ body }) => body).join("\n");
  expect(payload).toContain("request failed");
  expect(payload).toContain('"transaction":"POST /ok"');
  expect(payload).toContain('"transaction":"POST /fail"');
  expect(payload).not.toContain(MARKER);
  for (const { contentType } of sent) {
    expect(contentType).toBe("application/x-sentry-envelope");
  }
});

it("drops health probes and standalone queries but keeps queries inside requests", async () => {
  for (const name of ["/api/healthCheck", "/rpc/healthCheck"]) {
    Sentry.startInactiveSpan({ name, op: "http.server" }).end();
  }
  Sentry.startInactiveSpan({ name: "standalone-query", op: "db" }).end();
  Sentry.startSpan({ name: "/api/listModsV2", op: "http.server" }, () => {
    Sentry.startInactiveSpan({ name: "nested-query", op: "db" }).end();
  });
  await Sentry.flush();

  const payload = sent.map(({ body }) => body).join("\n");
  expect(payload).toContain("/api/listModsV2");
  expect(payload).toContain("nested-query");
  expect(payload).not.toContain("standalone-query");
  expect(payload).not.toContain("/api/healthCheck");
  expect(payload).not.toContain("/rpc/healthCheck");
});
