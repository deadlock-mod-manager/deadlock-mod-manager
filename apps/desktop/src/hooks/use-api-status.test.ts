import { describe, expect, it, mock } from "bun:test";
import type { ApiHealthData } from "./use-api-status";

mock.module("@/lib/api-client", () => ({ getApiHealth: async () => null }));

const { resolveApiStatus } = await import("./use-api-status");

const settled = { isLoading: false, isError: false };

describe("resolveApiStatus", () => {
  it("reports degraded when only Redis is down and offline when the database is down", () => {
    const health: ApiHealthData = {
      status: "degraded",
      db: { alive: true },
      redis: { alive: false, configured: true },
      version: "1.0.0",
      spec: "/docs/openapi.json",
    };

    expect(resolveApiStatus(health, settled)).toBe("degraded");
    expect(resolveApiStatus({ ...health, db: { alive: false } }, settled)).toBe(
      "offline",
    );
  });
});
