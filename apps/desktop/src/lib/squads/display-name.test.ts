import { describe, expect, it } from "bun:test";
import { defaultDisplayName } from "./display-name";

const STEAM_ID = "76561198000004321";

describe("defaultDisplayName", () => {
  it.each([
    ["  Haze main ", "Haze main"],
    ["x".repeat(40), "x".repeat(32)],
    [null, "Player4321"],
    [undefined, "Player4321"],
    ["   ", "Player4321"],
  ])("names %p as %p", (persona, expected) => {
    expect(defaultDisplayName(persona, STEAM_ID)).toBe(expected);
  });
});
