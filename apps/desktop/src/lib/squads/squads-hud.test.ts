import { describe, expect, it } from "bun:test";
import type { SquadsHudCheck } from "@/types/generated/SquadsHudCheck";
import { planSquadsHud, withLast } from "./squads-hud";

const current: SquadsHudCheck = {
  base: "current",
  libraryCopyCurrent: true,
  hudMods: { mods: [], unmanaged: [] },
};

const plan = (
  input: Partial<Parameters<typeof planSquadsHud>[0]> = {},
): ReturnType<typeof planSquadsHud> =>
  planSquadsHud({
    wanted: true,
    check: current,
    inLibrary: false,
    enabledInProfile: false,
    ...input,
  });

describe("planSquadsHud", () => {
  it("adds and enables the HUD in a profile that has none", () => {
    expect(plan()).toEqual({ steps: ["add", "enable"], notice: null });
  });

  it("leaves a profile that already loads it alone, so it is never added twice", () => {
    expect(plan({ inLibrary: true, enabledInProfile: true })).toEqual({
      steps: [],
      notice: null,
    });
  });

  it("enables the profile's own copy after a switch to a profile where it is off", () => {
    expect(plan({ inLibrary: true, enabledInProfile: false }).steps).toEqual([
      "enable",
    ]);
  });

  it("replaces a stale copy when the new layout is compatible", () => {
    expect(
      plan({
        inLibrary: true,
        enabledInProfile: true,
        check: { ...current, libraryCopyCurrent: false },
      }).steps,
    ).toEqual(["remove", "add", "enable"]);
  });

  it("removes it once it is not wanted, whatever the check says", () => {
    for (const check of [current, null]) {
      expect(
        plan({
          wanted: false,
          check,
          inLibrary: true,
          enabledInProfile: true,
        }),
      ).toEqual({ steps: ["remove"], notice: null });
    }
    expect(plan({ wanted: false }).steps).toEqual([]);
  });

  it("keeps it out when the game layout is incompatible", () => {
    const changed = { ...current, base: "changed" as const };
    expect(
      plan({ check: changed, inLibrary: true, enabledInProfile: true }),
    ).toEqual({ steps: ["disable"], notice: "outdated" });
    expect(plan({ check: changed })).toEqual({
      steps: [],
      notice: "outdated",
    });
  });

  it("fails closed when the layout could not be read or checked", () => {
    for (const check of [{ ...current, base: "unreadable" as const }, null]) {
      expect(plan({ check, inLibrary: true, enabledInProfile: true })).toEqual({
        steps: ["disable"],
        notice: "unchecked",
      });
    }
  });
});

describe("withLast", () => {
  it("moves the HUD to the end of the load order, where it loses every shared file", () => {
    expect(withLast(["hud", "a", "b"], "hud")).toEqual(["a", "b", "hud"]);
  });

  it("leaves an order alone when the HUD is already last or not loaded", () => {
    expect(withLast(["a", "hud"], "hud")).toBeNull();
    expect(withLast(["a", "b"], "hud")).toBeNull();
  });
});
