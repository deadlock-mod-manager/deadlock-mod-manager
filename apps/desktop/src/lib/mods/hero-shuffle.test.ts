import { describe, expect, it } from "bun:test";
import type { HeroModGroup } from "@/lib/mods/hero-mods";
import { placeholderModFromManifest } from "@/lib/store/utils/manifest-install-state";
import type { LocalMod } from "@/types/mods";
import {
  heroesInShuffle,
  isShufflePaused,
  rollsOnLaunch,
  withHeroesInShuffle,
  withHeroesOutOfShuffle,
  withPoolEntries,
} from "./hero-shuffle";
import type { ShuffleSelection } from "./hero-shuffle.types";

const skin = (remoteId: string, usesCriticalPaths = false): LocalMod => ({
  ...placeholderModFromManifest(
    remoteId,
    {
      enabled: false,
      shard: 0,
      currentVpks: [],
      disabledVpks: [],
      originalVpkNames: [],
    },
    [],
  ),
  usesCriticalPaths,
});

const group = (...skins: LocalMod[]): HeroModGroup<LocalMod> => ({
  skins,
  sounds: [],
  extras: [],
  activeSkins: [],
  activeSounds: [],
  activeExtras: [],
});

const haze = group(skin("h1"), skin("h2"), skin("critical", true));
const groups = new Map([
  ["Haze", haze],
  ["Ivy", group(skin("i1"))],
]);

const NONE: ShuffleSelection = {
  skinRandomizerEnabled: false,
  shuffleHeroes: {},
  randomizerSkins: {},
  randomizerDefaultHeroes: {},
};

describe("hero shuffle", () => {
  it("keeps rolling heroes set up before they had a mode of their own", () => {
    const old = {
      ...NONE,
      skinRandomizerEnabled: true,
      randomizerSkins: { h1: true, h2: true, i1: true } as const,
    };
    expect(heroesInShuffle(groups, old)).toEqual(["Haze"]);
    expect(rollsOnLaunch("Haze", haze, old)).toBe(true);
  });

  it("ticks the default look and every skin that can shuffle, and starts", () => {
    expect(withHeroesInShuffle(groups, NONE, ["Haze"])).toEqual({
      skinRandomizerEnabled: true,
      shuffleHeroes: { Haze: true },
      randomizerSkins: { h1: true, h2: true },
      randomizerDefaultHeroes: { Haze: true },
    });
  });

  it("brings back the user's own ticks when a hero returns to Shuffle", () => {
    const ticked = {
      ...NONE,
      skinRandomizerEnabled: true,
      shuffleHeroes: { Haze: true },
      randomizerSkins: { h1: true, h2: true } as const,
    };
    const out = withHeroesOutOfShuffle(ticked, ["Haze"]);
    expect(rollsOnLaunch("Haze", haze, out)).toBe(false);
    expect(withHeroesInShuffle(groups, out, ["Haze"])).toEqual(ticked);
  });

  it("stays in Shuffle when a pool gets too small to roll", () => {
    const old = {
      ...NONE,
      skinRandomizerEnabled: true,
      randomizerSkins: { h1: true, h2: true } as const,
    };
    const one = withPoolEntries(old, "Haze", ["h2"], false);
    expect(heroesInShuffle(groups, one)).toEqual(["Haze"]);
    expect(rollsOnLaunch("Haze", haze, one)).toBe(false);
  });

  it("stays paused when one more hero joins", () => {
    const paused = {
      ...withHeroesInShuffle(groups, NONE, ["Haze"]),
      skinRandomizerEnabled: false,
    };
    expect(isShufflePaused(groups, paused)).toBe(true);
    expect(
      withHeroesInShuffle(groups, paused, ["Ivy"]).skinRandomizerEnabled,
    ).toBe(false);
  });
});
