import { describe, expect, test } from "bun:test";
import { presetPosition, tierForScore } from "./scale";

describe("tierForScore", () => {
  test("maps the ends of the scale to the end tiers", () => {
    expect(tierForScore(0)).toBe("pretty");
    expect(tierForScore(1)).toBe("potato");
  });

  test("picks the closest stop", () => {
    expect(tierForScore(0.32)).toBe("balanced");
    expect(tierForScore(0.66)).toBe("sweaty");
  });

  test("clamps scores outside 0..1", () => {
    expect(tierForScore(-3)).toBe("pretty");
    expect(tierForScore(7)).toBe("potato");
  });
});

describe("presetPosition", () => {
  test("a harsher tier sits further right whatever the scores", () => {
    expect(presetPosition("potato", 0.3)).toBeGreaterThan(
      presetPosition("sweaty", 0.9),
    );
  });
});
