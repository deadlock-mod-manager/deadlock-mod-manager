import { describe, expect, test } from "bun:test";
import {
  syncLoginCompletedSchema,
  syncLoginFailedSchema,
  syncLoginStatusSchema,
  syncResponseSchema,
  syncServerCheckSchema,
} from "./sync-schemas";

const STEAM_ID = "76561198000000001";

describe("sync IPC schemas", () => {
  test("accept the payloads Rust serializes", () => {
    expect(
      syncLoginStatusSchema.parse({ signedIn: true, steamId: STEAM_ID }),
    ).toEqual({ signedIn: true, steamId: STEAM_ID });
    expect(
      syncLoginStatusSchema.parse({ signedIn: false, steamId: null }).signedIn,
    ).toBe(false);
    expect(
      syncLoginCompletedSchema.parse({
        server: "https://sync.example.com",
        steamId: STEAM_ID,
      }).steamId,
    ).toBe(STEAM_ID);
    for (const reason of [
      "rejected",
      "unavailable",
      "invalidResponse",
      "storageFailed",
    ]) {
      expect(
        syncLoginFailedSchema.safeParse({ server: "https://s.test", reason })
          .success,
      ).toBe(true);
    }
    expect(syncResponseSchema.parse({ status: 204, body: null }).status).toBe(
      204,
    );
    for (const check of [
      { status: "ok", protocol: 1 },
      { status: "unreachable" },
      { status: "notASyncServer" },
      { status: "incompatibleProtocol" },
    ]) {
      expect(syncServerCheckSchema.safeParse(check).success).toBe(true);
    }
  });

  test("reject payloads outside the contract", () => {
    expect(
      syncLoginCompletedSchema.safeParse({
        server: "https://sync.example.com",
        steamId: "not-a-steam-id",
      }).success,
    ).toBe(false);
    expect(
      syncLoginFailedSchema.safeParse({
        server: "https://sync.example.com",
        reason: "Token abc leaked",
      }).success,
    ).toBe(false);
    expect(syncResponseSchema.safeParse({ body: {} }).success).toBe(false);
    expect(syncServerCheckSchema.safeParse({ status: "ok" }).success).toBe(
      false,
    );
  });
});
