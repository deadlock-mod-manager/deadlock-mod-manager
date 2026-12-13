import { describe, expect, it } from "bun:test";
import { type ApiHealthData, resolveApiStatus } from "./api-status";

const baseHealth: ApiHealthData = {
  status: "ok",
  db: { alive: true },
  redis: { alive: true, configured: true },
  version: "1.0.0",
  spec: "/docs/openapi.json",
};

describe("resolveApiStatus", () => {
  it("returns unknown while loading without data", () => {
    expect(resolveApiStatus(undefined, { isLoading: true })).toBe("unknown");
  });

  it("returns offline on query error or missing data", () => {
    expect(resolveApiStatus(undefined, { isError: true })).toBe("offline");
    expect(resolveApiStatus(baseHealth, { isError: true })).toBe("offline");
    expect(resolveApiStatus(undefined)).toBe("offline");
  });

  it("returns healthy when db and redis are alive and status is ok", () => {
    expect(resolveApiStatus(baseHealth)).toBe("healthy");
  });

  it("returns degraded when only redis is down even if API reports status degraded", () => {
    expect(
      resolveApiStatus({
        ...baseHealth,
        status: "degraded",
        db: { alive: true },
        redis: { alive: false, configured: true },
      }),
    ).toBe("degraded");
  });

  it("returns offline when db is down", () => {
    expect(
      resolveApiStatus({
        ...baseHealth,
        status: "degraded",
        db: { alive: false },
        redis: { alive: true, configured: true },
      }),
    ).toBe("offline");
  });

  it("returns offline for unexpected non-ok status when db and redis are healthy", () => {
    expect(
      resolveApiStatus({
        ...baseHealth,
        status: "error",
      }),
    ).toBe("offline");
  });
});
