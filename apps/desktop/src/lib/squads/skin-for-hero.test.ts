import { describe, expect, it } from "bun:test";
import { ModCategory } from "@/lib/constants";
import { type SkinCandidate, isSkinForHero } from "./skin-for-hero";

const catalogMod = (overrides: Partial<SkinCandidate>): SkinCandidate => ({
  remoteId: "4242",
  name: "Neon Streetwear",
  hero: "Haze",
  category: ModCategory.SKINS,
  ...overrides,
});

describe("isSkinForHero", () => {
  const cases: [string, SkinCandidate, string, boolean][] = [
    ["a catalog skin of the hero", catalogMod({}), "Haze", true],
    [
      "a model replacement of the hero",
      catalogMod({ category: ModCategory.MODEL_REPLACEMENT }),
      "Haze",
      true,
    ],
    [
      "a skin whose hero only shows in its name",
      catalogMod({ hero: null, name: "Haze Ninja Outfit" }),
      "Haze",
      true,
    ],
    [
      "a skin the user moved to the hero by hand",
      catalogMod({ hero: "Wraith", heroOverride: "Haze" }),
      "Haze",
      true,
    ],
    ["a skin of another hero", catalogMod({ hero: "Wraith" }), "Haze", false],
    ["a hero key in another case", catalogMod({}), "haze", false],
    [
      "an ability sound pack",
      catalogMod({ category: ModCategory.ABILITY_SOUNDS }),
      "Haze",
      false,
    ],
    [
      "a skin whose files are only sounds",
      catalogMod({ detectedContent: "sound" }),
      "Haze",
      false,
    ],
    [
      "an extra placed on the hero by hand",
      catalogMod({ category: ModCategory.WEAPON_SOUNDS, heroOverride: "Haze" }),
      "Haze",
      false,
    ],
    [
      "a map",
      catalogMod({ category: ModCategory.MAPS, name: "Cozy Lane" }),
      "Haze",
      false,
    ],
    [
      "a HUD",
      catalogMod({ category: ModCategory.HUD, name: "Clean HUD" }),
      "Haze",
      false,
    ],
    ["a skin with no hero", catalogMod({ hero: null }), "Haze", false],
  ];

  it.each(cases)("%s", (_, mod, heroKey, expected) => {
    expect(isSkinForHero(mod, heroKey)).toBe(expected);
  });
});
