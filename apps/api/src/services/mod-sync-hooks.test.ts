import { expect, it, mock, spyOn } from "bun:test";
import { ReportRepository } from "@deadlock-mods/database";
import { createMockLogger } from "@deadlock-mods/logging";

// Bun module mocks persist across files; isolate the Redis mock from other suites.
if (process.env.DMM_SYNC_HOOKS_TEST_CHILD !== "1") {
  it("clears reports with isolated service mocks", () => {
    const result = Bun.spawnSync([process.execPath, "test", import.meta.path], {
      env: { ...process.env, DMM_SYNC_HOOKS_TEST_CHILD: "1" },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(new TextDecoder().decode(result.stderr)).toContain("2 pass");
    expect(result.exitCode).toBe(0);
  });
} else {
  const cached = new Map<string, number>();
  mock.module("@/lib/logger", () => ({
    logger: createMockLogger(),
    wideEventContext: { get: () => undefined },
  }));
  mock.module("@/lib/redis", () => ({
    cache: {
      mdel: async (keys: string[]) => {
        for (const key of keys) cached.delete(key);
        return true;
      },
    },
    redisPublisher: { publish: async () => 0 },
  }));
  const { ModSyncHooksService } = await import("./mod-sync-hooks");

  it.each([
    { isAudio: false, kept: "snd-42" },
    { isAudio: true, kept: "42" },
  ])(
    "drops only the updated submission's cached reports (isAudio: $isAudio)",
    async ({ isAudio, kept }) => {
      cached.clear();
      spyOn(ReportRepository.prototype, "deleteByIdentity").mockImplementation(
        async () => {
          for (const key of ["42", "snd-42"]) {
            cached.set(`reports:mod:${key}`, 5);
            cached.set(`reports:counts:${key}`, 5);
          }
          return 5;
        },
      );

      await ModSyncHooksService.getInstance().onModFilesUpdated(
        { id: "mod_1", name: "Mod", remoteId: "42", isAudio },
        new Date(0),
      );

      expect([...cached.keys()]).toEqual([
        `reports:mod:${kept}`,
        `reports:counts:${kept}`,
      ]);
    },
  );
}
