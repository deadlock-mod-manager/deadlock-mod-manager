import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { createMockLogger } from "@deadlock-mods/logging";
import { DesktopUpdatesService } from "../../services/desktop-updates";
import { getDesktopVersion } from "./desktop-version";

const createUpdates = () =>
  new DesktopUpdatesService(createMockLogger(), {
    latestStableMacTag: async () => "v1.2.2",
  });

afterEach(() => mock.restore());

test("returns the desktop version from the GitHub release manifest", async () => {
  const updates = createUpdates();
  spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({ version: "v1.2.3", platforms: {} }),
  );

  expect(await getDesktopVersion(updates)).toEqual({ version: "1.2.3" });
});

test("returns an unknown desktop version when the GitHub request fails", async () => {
  const updates = createUpdates();
  spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Network error"));

  expect(await getDesktopVersion(updates)).toEqual({ version: "unknown" });
});

test("returns an unknown desktop version when the manifest lacks a version", async () => {
  const updates = createUpdates();
  spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({ platforms: {} }),
  );

  expect(await getDesktopVersion(updates)).toEqual({ version: "unknown" });
});

test("keeps the last valid desktop release through failed refreshes", async () => {
  const updates = createUpdates();
  const clock = spyOn(Date, "now").mockReturnValue(0);
  spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ version: "1.2.3", platforms: {} }))
    .mockRejectedValueOnce(new TypeError("Network error"))
    .mockResolvedValueOnce(Response.json({ version: "bad tag", platforms: {} }))
    .mockResolvedValueOnce(Response.json({ version: "1.2.4", platforms: {} }));

  await updates.getManifest("stable", "latest.json");
  clock.mockReturnValue(6 * 60 * 1000);
  expect(await getDesktopVersion(updates)).toEqual({ version: "1.2.3" });
  expect(await getDesktopVersion(updates)).toEqual({ version: "1.2.3" });
  expect(await getDesktopVersion(updates)).toEqual({ version: "1.2.4" });
});

test("a delayed Mac release does not replace the current desktop version", async () => {
  const updates = createUpdates();
  spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ version: "1.2.3", platforms: {} }))
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(Response.json({ version: "1.2.2", platforms: {} }));

  await updates.getManifest("stable", "latest.json");
  const mac = await updates.getManifest("stable", "latest-macos.json");
  expect(mac.version).toBe("1.2.2");
  expect(await getDesktopVersion(updates)).toEqual({ version: "1.2.3" });
});
