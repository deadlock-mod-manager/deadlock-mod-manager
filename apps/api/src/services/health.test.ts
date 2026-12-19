import { afterEach, expect, it, mock, spyOn } from "bun:test";
import { createMockLogger } from "@deadlock-mods/logging";

// Bun module mocks persist across files; isolate the Redis mock from other suites.
if (process.env.DMM_HEALTH_TEST_CHILD !== "1") {
  it("caches health checks with an isolated Redis mock", () => {
    const result = Bun.spawnSync([process.execPath, "test", import.meta.path], {
      env: { ...process.env, DMM_HEALTH_TEST_CHILD: "1" },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(new TextDecoder().decode(result.stderr)).toContain("1 pass");
    expect(result.exitCode).toBe(0);
  });
} else {
  mock.module("../lib/logger", () => ({ logger: createMockLogger() }));
  mock.module("../lib/redis", () => ({ redis: {} }));

  const { HealthService } = await import("./health");

  afterEach(() => mock.restore());

  it("shares one health check between callers until the result expires", async () => {
    const clock = spyOn(Date, "now").mockReturnValue(0);
    const service = new HealthService();
    const checkDb = spyOn(service, "checkDb").mockResolvedValue({
      alive: true,
    });
    spyOn(service, "checkRedis").mockResolvedValue({
      alive: true,
      configured: true,
    });

    await Promise.all([service.cachedCheck(), service.cachedCheck()]);
    await service.cachedCheck();
    expect(checkDb).toHaveBeenCalledTimes(1);

    clock.mockReturnValue(5_000);
    await service.cachedCheck();
    expect(checkDb).toHaveBeenCalledTimes(2);
  });
}
