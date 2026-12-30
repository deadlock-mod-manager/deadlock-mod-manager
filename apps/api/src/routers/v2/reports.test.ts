import { expect, it, mock, spyOn } from "bun:test";
import {
  type NewReport,
  PolicyRuleRepository,
  type Report,
  ReportRepository,
} from "@deadlock-mods/database";
import { createMockLogger } from "@deadlock-mods/logging";
import { call } from "@orpc/server";

// Bun module mocks persist across files; isolate the router's dependencies from other suites.
if (process.env.DMM_REPORTS_TEST_CHILD !== "1") {
  it("limits reports with isolated service mocks", () => {
    const result = Bun.spawnSync([process.execPath, "test", import.meta.path], {
      env: { ...process.env, DMM_REPORTS_TEST_CHILD: "1" },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(new TextDecoder().decode(result.stderr)).toContain("2 pass");
    expect(result.exitCode).toBe(0);
  });
} else {
  const stored: Report[] = [];
  const counters = new Map<string, number>();
  const fetchSnapshot = mock(async () => ({
    slug: "42",
    name: "Mod",
    author: "Author",
    isMap: false,
  }));

  mock.module("@/lib/constants", () => ({ CACHE_TTL: {} }));
  mock.module("@/lib/logger", () => ({
    logger: createMockLogger(),
    wideEventContext: { get: () => undefined },
  }));
  mock.module("@/lib/redis", () => ({
    cache: {},
    redis: {
      rateLimit: async (key: string, windowSeconds: number) => {
        const current = (counters.get(key) ?? 0) + 1;
        counters.set(key, current);
        return [current, windowSeconds];
      },
    },
  }));
  mock.module("@/services/gamebanana-submission", () => ({
    fetchGameBananaSubmissionSnapshot: fetchSnapshot,
    gameBananaIdentitySlug: () => "42",
    parseGameBananaSlug: (submissionId: string) => ({
      provider: "gamebanana",
      submissionType: "mod",
      submissionId,
    }),
  }));
  mock.module("@/services/legacy-client-compat", () => ({
    resolveLegacyModId: async () => null,
  }));

  spyOn(PolicyRuleRepository.prototype, "find").mockResolvedValue(null);
  spyOn(
    ReportRepository.prototype,
    "findByIdentityAndReporter",
  ).mockImplementation(
    async (_identity, reporterHardwareId) =>
      stored.find((row) => row.reporterHardwareId === reporterHardwareId) ??
      null,
  );
  spyOn(ReportRepository.prototype, "create").mockImplementation(
    async (data: NewReport) => {
      const report: Report = {
        id: `report_${stored.length}`,
        modId: null,
        provider: "gamebanana",
        submissionType: "mod",
        submissionId: "42",
        modName: null,
        modAuthor: null,
        reporterHardwareId: data.reporterHardwareId ?? null,
        discordMessageId: null,
        createdAt: null,
        updatedAt: null,
      };
      stored.push(report);
      return report;
    },
  );

  const { reportsRouter } = await import("./reports");
  const report = (clientIp: string, reporterHardwareId?: string) =>
    call(
      reportsRouter.createReport,
      { modId: "42", reporterHardwareId },
      { context: { session: null, clientIp }, path: ["createReport"] },
    );

  it("stores at most two reports per address and mod, whatever hardware ID is sent", async () => {
    const statuses: string[] = [];
    for (const hardwareId of ["a", "b", "c", undefined]) {
      statuses.push((await report("192.0.2.1", hardwareId)).status);
    }
    expect(statuses).toEqual(["success", "success", "error", "error"]);
    expect((await report("192.0.2.2", "d")).status).toBe("success");
  });

  it("rejects repeats and floods without calling GameBanana", async () => {
    await report("192.0.2.3", "repeat");
    fetchSnapshot.mockClear();

    for (let request = 2; request <= 20; request++) {
      expect((await report("192.0.2.3", "repeat")).status).toBe("error");
    }
    await expect(report("192.0.2.3", "other")).rejects.toMatchObject({
      code: "TOO_MANY_REQUESTS",
    });
    expect(fetchSnapshot).not.toHaveBeenCalled();
  });
}
