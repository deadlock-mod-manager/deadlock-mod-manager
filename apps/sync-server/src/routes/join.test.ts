import { expect, it } from "bun:test";
import { createApp } from "../app";
import { openDatabase } from "../db/database";
import { generateInviteCode } from "../secrets";

const setup = (publicUrl = "https://sync.example.com") => {
  const db = openDatabase(":memory:");
  // A closed database throws on any query, proving the page never touches it
  db.close();
  return createApp({
    db,
    publicUrl,
    accessMode: "closed",
    allowedSteamIds: new Set(),
    resolveSteamId: async () => null,
    resolveClientIp: () => "127.0.0.1",
    verifySteamAssertion: async () => false,
    clock: () => Date.now(),
  });
};

it("serves a landing page with the deep link, code and web link, without identity or database", async () => {
  const code = generateInviteCode();
  const res = await setup().request(`/join/${code}`);
  const body = await res.text();

  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  expect(res.headers.get("content-security-policy")).toContain(
    "default-src 'none'; style-src 'unsafe-inline'",
  );
  expect(body).toContain(
    `href="deadlock-mod-manager://sync/join?server=https%3A%2F%2Fsync.example.com&amp;code=${code}"`,
  );
  expect(body).toContain(`<code>https://sync.example.com/join/${code}</code>`);
  expect(body).toContain(`<code>${code}</code>`);
  expect(body).toContain("go to Squads, and paste this link or");
});

it("escapes the server URL it embeds", async () => {
  const res = await setup('https://x.test/"><script>alert(1)</script>').request(
    `/join/${generateInviteCode()}`,
  );
  const body = await res.text();

  expect(body).not.toContain("<script>");
  expect(body).toContain("&lt;script&gt;");
});

it("answers a malformed code with a generic 404 that echoes nothing", async () => {
  const app = setup();
  const hostile = encodeURIComponent('"><script>alert(1)</script>');
  for (const code of [hostile, "short", "x".repeat(21), "x".repeat(19)]) {
    const res = await app.request(`/join/${code}`);
    const body = await res.text();

    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(body).not.toContain("script");
    expect(body).not.toContain(code);
    expect(body).not.toContain("deadlock-mod-manager://");
  }
});
