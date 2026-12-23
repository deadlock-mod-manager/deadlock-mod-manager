import { expect, it } from "bun:test";
import { selectModsToCheck } from "@/lib/mods/mods-to-check";
import { type LocalMod, ModStatus } from "@/types/mods";

const downloadedAt = new Date("2026-01-01");
const modFor = (remoteId: string, changes: Partial<LocalMod> = {}) =>
  ({
    remoteId,
    remoteUrl: "https://gamebanana.com/mods/" + remoteId,
    status: ModStatus.Downloaded,
    downloadedAt,
    selectedDownloads: [
      { name: "a.zip", url: "https://gamebanana.com/dl/1", size: 1 },
    ],
    ...changes,
  }) as LocalMod;

it("asks for updates again only when a mod changed in a way the check uses", () => {
  const first = selectModsToCheck({ localMods: [modFor("1"), modFor("2")] });

  const enabled = [modFor("1", { status: ModStatus.Installed }), modFor("2")];
  expect(selectModsToCheck({ localMods: enabled })).toBe(first);

  const updated = [modFor("1", { downloadedAt: new Date() }), modFor("2")];
  expect(selectModsToCheck({ localMods: updated }).revision).toBe(
    first.revision + 1,
  );
});
