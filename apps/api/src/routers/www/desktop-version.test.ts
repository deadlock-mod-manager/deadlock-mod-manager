import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { getDesktopVersion } from "./desktop-version";

afterEach(() => mock.restore());

test("returns the desktop version from the GitHub release manifest", async () => {
  spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({ version: "1.2.3" }),
  );

  expect(await getDesktopVersion()).toEqual({ version: "1.2.3" });
});

test("returns an unknown desktop version when the GitHub request fails", async () => {
  spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Network error"));

  expect(await getDesktopVersion()).toEqual({ version: "unknown" });
});

test("returns an unknown desktop version when the manifest lacks a version", async () => {
  spyOn(globalThis, "fetch").mockResolvedValue(Response.json({}));

  expect(await getDesktopVersion()).toEqual({ version: "unknown" });
});
