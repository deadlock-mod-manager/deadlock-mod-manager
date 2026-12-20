import { describe, expect, it } from "bun:test";
import { memberMains } from "./member-mains";

describe("memberMains", () => {
  it.each([
    [undefined, []],
    [null, []],
    [[], []],
    [
      ["haze", "Haze", "Wraith", "Someone New"],
      ["Haze", "Someone New", "Wraith"],
    ],
  ])("turns %p into %p", (mains, names) => {
    expect(memberMains(mains).map(({ hero }) => hero)).toEqual(names);
  });

  it("orders like the roster strip: top priority, then priority, then the rest, each by name", () => {
    expect(
      memberMains(["Wraith", "Haze", "Mirage", "Abrams", "Bebop"], {
        Mirage: "high",
        Abrams: "high",
        Wraith: "top",
        Dynamo: "top",
      }),
    ).toEqual([
      { hero: "Wraith", tier: "top" },
      { hero: "Abrams", tier: "high" },
      { hero: "Mirage", tier: "high" },
      { hero: "Bebop", tier: "default" },
      { hero: "Haze", tier: "default" },
    ]);
  });
});
