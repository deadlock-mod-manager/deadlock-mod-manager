import { describe, expect, it } from "bun:test";
import { MAX_MAIN_HEROES } from "@deadlock-mods/shared";
import {
  addSuggestedHeroes,
  heroesByTier,
  type MainRoster,
  pruneMainPriorities,
  setHeroTier,
} from "./main-priorities";

const roster = (
  heroes: string[],
  priorities: MainRoster["priorities"] = {},
): MainRoster => ({ heroes, priorities });

const full = roster(
  Array.from({ length: MAX_MAIN_HEROES }, (_, i) => `Hero ${i}`),
  { "Hero 0": "top" },
);

describe("setHeroTier", () => {
  it.each([
    [
      "adds at the default tier",
      roster([]),
      "Haze",
      "default",
      roster(["Haze"]),
    ],
    [
      "adds straight to a tier",
      roster(["Wraith"]),
      "Haze",
      "top",
      roster(["Wraith", "Haze"], { Haze: "top" }),
    ],
    [
      "raises a main",
      roster(["Haze"], { Haze: "high" }),
      "Haze",
      "top",
      roster(["Haze"], { Haze: "top" }),
    ],
    [
      "lowers a main back to the default tier",
      roster(["Haze", "Wraith"], { Haze: "top", Wraith: "high" }),
      "Haze",
      "default",
      roster(["Haze", "Wraith"], { Wraith: "high" }),
    ],
    [
      "removes a main with its tier",
      roster(["Haze", "Wraith"], { Haze: "top" }),
      "Haze",
      null,
      roster(["Wraith"]),
    ],
    ["changes nothing past the limit", full, "Haze", "top", full],
    ["removing a hero not picked changes nothing", full, "Haze", null, full],
  ] as const)("%s", (_case, start, hero, tier, expected) => {
    expect(setHeroTier(start, hero, tier)).toEqual(expected);
  });

  it("still removes a main from a full roster", () => {
    expect(setHeroTier(full, "Hero 0", null)).toEqual(
      roster(full.heroes.slice(1)),
    );
  });
});

describe("pruneMainPriorities", () => {
  it("keeps tiers of mains only", () => {
    expect(
      pruneMainPriorities(["Haze"], { Haze: "top", Wraith: "high" }),
    ).toEqual({ Haze: "top" });
  });
});

describe("heroesByTier", () => {
  it("puts top priority first, then priority, by name within a tier", () => {
    expect(
      heroesByTier(["Wraith", "Haze", "Bebop", "Dynamo", "Abrams"], {
        Wraith: "top",
        Haze: "high",
        Dynamo: "high",
      }),
    ).toEqual(["Wraith", "Dynamo", "Haze", "Abrams", "Bebop"]);
  });
});

describe("addSuggestedHeroes", () => {
  it("makes the most played top priority and the next two priority, keeping the picks", () => {
    expect(
      addSuggestedHeroes(roster(["Bebop"]), ["Haze", "Wraith", "Abrams"]),
    ).toEqual(
      roster(["Bebop", "Haze", "Wraith", "Abrams"], {
        Haze: "top",
        Wraith: "high",
        Abrams: "high",
      }),
    );
  });

  it("never lowers a tier the user raised", () => {
    expect(
      addSuggestedHeroes(roster(["Wraith"], { Wraith: "top" }), [
        "Haze",
        "Wraith",
      ]),
    ).toEqual(roster(["Wraith", "Haze"], { Wraith: "top", Haze: "top" }));
  });

  it("gives no tier to a hero the limit keeps out", () => {
    expect(addSuggestedHeroes(full, ["Haze"])).toEqual(full);
  });
});
