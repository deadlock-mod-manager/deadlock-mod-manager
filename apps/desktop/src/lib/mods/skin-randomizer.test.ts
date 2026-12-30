import { describe, expect, it } from "bun:test";
import type { HeroModGroup } from "@/lib/mods/hero-mods";
import type { ModFileTree } from "@/types/mods";
import {
  canRandomizeMod,
  currentOutcome,
  isRandomizedPool,
  pickRandomOutcome,
  randomizerPool,
} from "./skin-randomizer";

type TestSkin = {
  remoteId: string;
  usesCriticalPaths?: boolean;
  installedFileTree?: ModFileTree;
  installedVpks?: string[];
  chosenVpks?: string[];
};

const singleFile: ModFileTree = {
  files: [
    {
      name: "a.vpk",
      path: "a.vpk",
      size: 1,
      is_selected: true,
      archive_name: "",
    },
  ],
  total_files: 1,
  has_multiple_files: false,
};

// Two files from the same archive: the user has to pick which ones to install.
const needsPick: ModFileTree = {
  files: [
    {
      name: "a.vpk",
      path: "a.vpk",
      size: 1,
      is_selected: true,
      archive_name: "x",
    },
    {
      name: "b.vpk",
      path: "b.vpk",
      size: 1,
      is_selected: false,
      archive_name: "x",
    },
  ],
  total_files: 2,
  has_multiple_files: true,
};

const skin = (
  remoteId: string,
  overrides: Partial<TestSkin> = {},
): TestSkin => ({
  remoteId,
  installedFileTree: singleFile,
  ...overrides,
});

const group = (...skins: TestSkin[]): HeroModGroup<TestSkin> => ({
  skins,
  sounds: [],
  extras: [],
  activeSkins: [],
  activeSounds: [],
  activeExtras: [],
});

describe("canRandomizeMod", () => {
  it("accepts a skin that installs without questions", () => {
    expect(canRandomizeMod(skin("a"))).toBe(true);
  });

  it("rejects a skin that writes to critical paths", () => {
    expect(canRandomizeMod(skin("a", { usesCriticalPaths: true }))).toBe(false);
  });

  it("rejects a skin whose variant was never picked", () => {
    expect(canRandomizeMod(skin("a", { installedFileTree: needsPick }))).toBe(
      false,
    );
  });

  it("accepts a version chosen beforehand until an update drops one of its files", () => {
    const chosen = { installedFileTree: needsPick, chosenVpks: ["x/b.vpk"] };
    expect(canRandomizeMod(skin("1", chosen))).toBe(true);
    expect(
      canRandomizeMod(
        skin("1", { ...chosen, chosenVpks: ["x/b.vpk", "x/gone.vpk"] }),
      ),
    ).toBe(false);
  });

  it("accepts a variant skin once a previous install picked the files", () => {
    expect(
      canRandomizeMod(
        skin("a", {
          installedFileTree: needsPick,
          installedVpks: ["pak01_dir.vpk"],
        }),
      ),
    ).toBe(true);
  });

  it("leaves a skin without a stored file tree to the launch", () => {
    expect(canRandomizeMod(skin("a", { installedFileTree: undefined }))).toBe(
      true,
    );
  });
});

describe("randomizerPool", () => {
  it("holds only the selected skins", () => {
    const pool = randomizerPool(
      "Haze",
      group(skin("a"), skin("b"), skin("c")),
      {
        randomizerSkins: { a: true, c: true },
        randomizerDefaultHeroes: {},
      },
    );
    expect(pool.map((entry) => entry?.remoteId)).toEqual(["a", "c"]);
  });

  it("adds the default look when the hero allows it", () => {
    const pool = randomizerPool("Haze", group(skin("a")), {
      randomizerSkins: { a: true },
      randomizerDefaultHeroes: { Haze: true },
    });
    expect(pool).toEqual([null, skin("a")]);
    expect(isRandomizedPool(pool)).toBe(true);
  });

  it("leaves out selected skins that cannot be installed silently", () => {
    const pool = randomizerPool(
      "Haze",
      group(skin("a"), skin("b", { usesCriticalPaths: true })),
      { randomizerSkins: { a: true, b: true }, randomizerDefaultHeroes: {} },
    );
    expect(isRandomizedPool(pool)).toBe(false);
  });
});

describe("pickRandomOutcome", () => {
  const pool = [null, skin("a"), skin("b")];

  it("maps the random range evenly onto the pool", () => {
    expect(pickRandomOutcome(pool, undefined, () => 0)).toBeNull();
    expect(pickRandomOutcome(pool, undefined, () => 0.5)?.remoteId).toBe("a");
    expect(pickRandomOutcome(pool, undefined, () => 0.99)?.remoteId).toBe("b");
  });

  it("stays in range for a random source that returns 1", () => {
    expect(pickRandomOutcome(pool, undefined, () => 1)?.remoteId).toBe("b");
  });

  it("never repeats the skin the hero wore last", () => {
    for (const roll of [0, 0.4, 0.6, 0.99]) {
      expect(pickRandomOutcome(pool, skin("a"), () => roll)?.remoteId).not.toBe(
        "a",
      );
    }
  });

  it("never repeats the default look the hero wore last", () => {
    for (const roll of [0, 0.4, 0.6, 0.99]) {
      expect(pickRandomOutcome(pool, null, () => roll)).not.toBeNull();
    }
  });

  it("alternates when the pool holds two", () => {
    expect(
      pickRandomOutcome([skin("a"), skin("b")], skin("b"), () => 0.99)
        ?.remoteId,
    ).toBe("a");
  });

  it("rolls from the whole pool when last time is not in it", () => {
    expect(pickRandomOutcome(pool, skin("z"), () => 0.99)?.remoteId).toBe("b");
  });
});

describe("currentOutcome", () => {
  it("is the default look when no skin is installed", () => {
    expect(currentOutcome([])).toBeNull();
  });

  it("is the one installed skin", () => {
    expect(currentOutcome([skin("a")])?.remoteId).toBe("a");
  });

  it("is unknown with several skins installed", () => {
    expect(currentOutcome([skin("a"), skin("b")])).toBeUndefined();
  });
});
