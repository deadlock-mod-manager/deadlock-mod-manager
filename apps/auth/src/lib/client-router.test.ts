import { expect, test } from "bun:test";
import { join } from "node:path";
import { createClientRouter } from "./client-router";

test("a missing asset cannot cache the sign-in page under its URL", async () => {
  const router = createClientRouter(join(import.meta.dir, "../.."));
  const asset = await router.request("/assets/index-missing.js");
  expect(asset.status).toBe(404);
  expect(asset.headers.get("Cache-Control")).toBe("no-store");

  const page = await router.request("/login");
  expect(page.status).toBe(200);
  expect(page.headers.get("Content-Type")).toContain("text/html");
  expect(page.headers.get("Cache-Control")).toBe("no-store");
});
