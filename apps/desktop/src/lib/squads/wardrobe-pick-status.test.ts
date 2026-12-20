import { describe, expect, it } from "bun:test";
import { type PickStatus } from "./wardrobe";
import { wardrobePickStatus } from "./wardrobe-pick-status";

const base = {
  hero: "Haze",
  applying: false,
  putOn: null,
  pending: false,
  live: false,
  hotSwapStatus: null,
} as const;

describe("wardrobePickStatus", () => {
  it("with the game closed, reports the pick being put on, then how it went for that hero only", () => {
    const outcome: PickStatus = { kind: "gameStarted" };

    expect(
      wardrobePickStatus({ ...base, mode: "now", applying: true }),
    ).toEqual({ kind: "applying" });
    expect(
      wardrobePickStatus({
        ...base,
        mode: "now",
        putOn: { hero: "Haze", status: outcome },
      }),
    ).toBe(outcome);
    expect(
      wardrobePickStatus({
        ...base,
        mode: "now",
        putOn: { hero: "Abrams", status: outcome },
      }),
    ).toBeNull();
  });

  it("for the next match, says nothing until the pick is pending or live", () => {
    expect(wardrobePickStatus({ ...base, mode: "nextMatch" })).toBeNull();
    expect(
      wardrobePickStatus({ ...base, mode: "nextMatch", live: true }),
    ).toEqual({ kind: "live" });
  });
});
