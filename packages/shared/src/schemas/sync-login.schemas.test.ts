import { describe, expect, it } from "vitest";
import {
  exchangeLoginInputSchema,
  exchangeLoginResponseSchema,
  startLoginInputSchema,
  startLoginResponseSchema,
  SYNC_LOGIN_CALLBACK_PATH,
  syncServerInfoSchema,
} from "./sync-login.schemas";

const code = "a".repeat(43);

describe("sync login schemas", () => {
  it("reads a server that predates `auth` as signing in with Steam OpenID", () => {
    const info = { app: "deadlock-mod-manager-sync", protocol: 1 };
    expect(syncServerInfoSchema.parse(info).auth).toBe("steam-openid");
    expect(syncServerInfoSchema.parse({ ...info, auth: "dmm" }).auth).toBe(
      "dmm",
    );
  });

  it("accepts only a lowercase hex SHA-256 challenge", () => {
    expect(
      startLoginInputSchema.safeParse({ challenge: "0".repeat(64) }).success,
    ).toBe(true);
    expect(
      startLoginInputSchema.safeParse({ challenge: "A".repeat(64) }).success,
    ).toBe(false);
    expect(
      startLoginInputSchema.safeParse({ challenge: "0".repeat(63) }).success,
    ).toBe(false);
  });

  it.each([
    [42, false],
    [43, true],
    [256, true],
    [257, false],
  ])("exchange secret of %i chars is valid: %s", (length, valid) => {
    expect(
      exchangeLoginInputSchema.safeParse({ code, secret: "s".repeat(length) })
        .success,
    ).toBe(valid);
  });

  it("rejects a malformed code", () => {
    expect(
      exchangeLoginInputSchema.safeParse({
        code: "short",
        secret: "s".repeat(43),
      }).success,
    ).toBe(false);
  });

  it("validates the response shapes", () => {
    expect(
      startLoginResponseSchema.safeParse({ url: "https://x.example/a" })
        .success,
    ).toBe(true);
    expect(
      exchangeLoginResponseSchema.safeParse({
        token: code,
        steamId: "76561198000000000",
        expiresAt: new Date().toISOString(),
      }).success,
    ).toBe(true);
    expect(
      exchangeLoginResponseSchema.safeParse({ token: code, steamId: "1" })
        .success,
    ).toBe(false);
  });

  it("keeps the deep-link path stable", () => {
    expect(SYNC_LOGIN_CALLBACK_PATH).toBe("sync/callback");
  });
});
