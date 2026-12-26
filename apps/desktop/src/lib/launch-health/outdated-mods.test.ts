import { describe, expect, it } from "bun:test";
import { currentFinding, updateOutdatedMods } from "./outdated-mods";
import type { SessionReport } from "./types";

const DOWNLOADED_AT = "2026-10-01T10:00:00.000Z";

const report = (
  startedAt: string,
  overrides: Partial<SessionReport>,
): SessionReport => ({
  sessionId: startedAt,
  startedAt,
  endedAt: null,
  uptimeSecs: 20,
  exitCode: null,
  exitCodeSource: null,
  classification: "clean",
  dump: null,
  crashSuspect: null,
  consoleClean: null,
  launchedByDmm: true,
  dmmStopped: false,
  buildChanged: false,
  recovered: false,
  fingerprint: {
    clientVersion: 6965,
    steamBuildId: null,
    launchArgs: [],
    condebug: false,
    autoexecHash: null,
    addonPaths: [{ path: "citadel/addons", vpkCount: 1, digest: "d1" }],
    perfConfig: null,
    client: {
      profileId: "default",
      profileName: "Default Profile",
      mods: [
        {
          remoteId: "hud",
          name: "HUD",
          downloadedAt: DOWNLOADED_AT,
          variant: null,
          enabledAt: null,
        },
      ],
    },
  },
  ...overrides,
});

const crash = (startedAt: string, proven = true) =>
  report(startedAt, {
    classification: "crash",
    crashSuspect: {
      resourcePath: "panorama/layout/hud.vxml_c",
      vpk: "pak01_dir.vpk",
      modId: "hud",
      modName: "HUD",
      evidence: proven ? { kind: "missingPanel", panel: "Clock" } : null,
    },
  });

describe("updateOutdatedMods", () => {
  it("marks only mods with evidence", () => {
    expect(Object.keys(updateOutdatedMods({}, [crash("1")]))).toEqual(["hud"]);
    expect(updateOutdatedMods({}, [crash("1", false)])).toEqual({});
  });

  it("lets the latest session decide, whatever order reports arrive in", () => {
    expect(updateOutdatedMods({}, [report("2", {}), crash("1")])).toEqual({});
    expect(
      updateOutdatedMods({}, [crash("2"), report("1", {})]),
    ).toHaveProperty("hud");
  });

  it("keeps the mark after a normal session without the mod's files", () => {
    const { fingerprint } = report("2", {});
    const { client } = fingerprint;
    const marked = updateOutdatedMods({}, [crash("1")]);
    const withoutFiles = [
      { ...fingerprint, addonPaths: [] },
      {
        ...fingerprint,
        client: { profileId: "default", profileName: "Default", mods: [] },
      },
      {
        ...fingerprint,
        client: client && {
          ...client,
          mods: client.mods.map((mod) =>
            Object.assign({}, mod, { variant: "small.zip" }),
          ),
        },
      },
    ];
    for (const session of withoutFiles) {
      expect(
        updateOutdatedMods(marked, [report("2", { fingerprint: session })]),
      ).toEqual(marked);
    }
  });
});

it("drops the finding once the mod's files are replaced", () => {
  const { hud } = updateOutdatedMods({}, [crash("1")]);
  expect(currentFinding(hud, { downloadedAt: new Date(DOWNLOADED_AT) })).toBe(
    hud,
  );
  expect(
    currentFinding(hud, { downloadedAt: new Date("2026-12-24T10:00:00Z") }),
  ).toBeNull();
});
