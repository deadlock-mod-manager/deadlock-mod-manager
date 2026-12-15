import { afterEach, expect, it } from "bun:test";
import { lstat, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { ScenarioId } from "./scenarios";
import { runE2eWorld } from "./supervisor";
import { removeOwnedWorld } from "./world";

const worlds: string[] = [];
afterEach(async () => {
  for (const world of worlds.splice(0)) await removeOwnedWorld(world);
});
it("rejects native desktop scenarios before launching without explicit opt-in", async () => {
  let launched = false;
  await expect(
    runE2eWorld({
      runId: "native-opt-in",
      caseId: "profiles-pointer",
      attempt: 1,
      runPhase: async () => {
        launched = true;
        return { exitCode: 0, output: "" };
      },
    }),
  ).rejects.toThrow("--allow-native-input");
  expect(launched).toBe(false);
});
for (const fault of ["launch", "oracle"]) {
  it(`retains final inventories and the original ${fault} failure`, async () => {
    const result = await runE2eWorld({
      runId: "supervisor-unit",
      caseId: "about-smoke",
      attempt: 1,
      runPhase: async () => {
        if (fault === "launch") throw new Error("synthetic launch failure");
        return { exitCode: 0, output: "" };
      },
    });
    worlds.push(result.worldDirectory);
    expect(result.passed).toBe(false);
    const document = await readFile(
      path.join(result.worldDirectory, "artifacts", "result.json"),
      "utf8",
    );
    expect(document).toContain(
      fault === "launch"
        ? "synthetic launch failure"
        : "phase-completed-smoke.json",
    );
    expect(
      await readFile(
        path.join(result.worldDirectory, "artifacts", "files-after.json"),
        "utf8",
      ),
    ).toContain('"game"');
    expect(
      await readFile(
        path.join(result.worldDirectory, "artifacts", "network.ndjson"),
        "utf8",
      ),
    ).toBe("");
  });
}

it.skipIf(process.platform !== "linux")(
  "keeps Chromium's socket path short and removes the temporary alias after launch failure",
  async () => {
    let temporary = "";
    const result = await runE2eWorld({
      runId: "long-run-identifier-for-chromium-socket-regression",
      caseId: "about-smoke",
      attempt: 1,
      runPhase: async (environment) => {
        const config = await readFile(
          z.string().parse(environment.DMM_E2E_CONFIG),
          "utf8",
        );
        temporary = z
          .object({ roots: z.object({ temporary: z.string() }) })
          .parse(JSON.parse(config)).roots.temporary;
        await writeFile(path.join(temporary, "probe"), "owned");
        throw new Error("synthetic launch failure");
      },
    });
    worlds.push(result.worldDirectory);
    expect(
      await readFile(
        path.join(result.worldDirectory, "temporary", "probe"),
        "utf8",
      ),
    ).toBe("owned");
    const socket = path.join(
      temporary,
      "org.chromium.Chromium.XXXXXX",
      "SingletonSocket",
    );
    expect(Buffer.byteLength(socket)).toBeLessThan(108);
    await expect(lstat(temporary)).rejects.toMatchObject({ code: "ENOENT" });
  },
);

it("serves hero assets used after installs and launch preparation without unexpected requests", async () => {
  let checked = false;
  const result = await runE2eWorld({
    runId: "hero-assets",
    caseId: "about-smoke",
    attempt: 1,
    runPhase: async (environment) => {
      const response = await fetch(
        `${environment.HTTP_PROXY}/v1/assets/heroes?only_active=true`,
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual([]);
      checked = true;
      return {
        exitCode: 1,
        output: "fixture contract checked without launching the app",
      };
    },
  });
  worlds.push(result.worldDirectory);
  expect(result.unexpectedRequests).toEqual([]);
  expect(checked).toBe(true);
});

it("answers catalog sync's category requests, after a case's own", async () => {
  const categories = async (caseId: ScenarioId) => {
    const bodies: unknown[] = [];
    const result = await runE2eWorld({
      runId: "categories",
      caseId,
      attempt: 1,
      runPhase: async (environment) => {
        for (const type of ["Mod", "Sound", "Wip"]) {
          const response = await fetch(
            `${environment.HTTP_PROXY}/apiv11/${type}/Categories?_idGameRow=20948&_sSort=a_to_z&_bShowEmpty=true`,
          );
          expect(response.status).toBe(200);
          bodies.push(await response.json());
        }
        return {
          exitCode: 1,
          output: "fixture contract checked without launching the app",
        };
      },
    });
    worlds.push(result.worldDirectory);
    expect(result.unexpectedRequests).toEqual([]);
    // runE2eWorld catches the phase's failures, so check it got every answer.
    expect(bodies).toHaveLength(3);
    return bodies;
  };
  expect(await categories("about-smoke")).toEqual([[], [], []]);
  // catalog-upgrade serves its own Mod tree.
  expect((await categories("gamebanana-legacy-catalog"))[0]).not.toEqual([]);
});
