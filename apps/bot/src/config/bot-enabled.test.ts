import { describe, expect, it } from "bun:test";
import { botEnabledSchema } from "./bot-enabled";

describe("BOT_ENABLED", () => {
  it("reads only the strings true and false, defaulting to disabled", () => {
    expect(botEnabledSchema.parse(undefined)).toBe(false);
    expect(botEnabledSchema.parse("false")).toBe(false);
    expect(botEnabledSchema.parse("true")).toBe(true);
    expect(() => botEnabledSchema.parse("1")).toThrow();
    expect(() => botEnabledSchema.parse("yes")).toThrow();
  });
});
