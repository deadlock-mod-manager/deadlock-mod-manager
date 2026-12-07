import { describe, expect, it } from "bun:test";
import {
  loadoutSchema,
  MAX_LOADOUT_BYTES,
  MAX_LOADOUT_HEROES,
  MAX_LOADOUT_MODS_PER_HERO,
} from "@deadlock-mods/shared";
import { ModCategory } from "@/lib/constants";
import { type ModFile, type ModFileTree, ModStatus } from "@/types/mods";
import {
  buildLoadout,
  heroesOutsideRoster,
  type LoadoutSourceMod,
  loadoutsEqual,
  shownOwnPicks,
} from "./build-loadout";

const makeMod = (
  remoteId: string,
  overrides: Partial<LoadoutSourceMod> = {},
): LoadoutSourceMod => ({
  remoteId,
  name: "Some Cosmetic",
  hero: null,
  category: ModCategory.SKINS,
  status: ModStatus.Installed,
  detectedHero: null,
  heroOverride: "Haze",
  isAudio: false,
  ...overrides,
});

const build = (
  mods: LoadoutSourceMod[],
  friendPlacedModIds: ReadonlySet<string> = new Set(),
  displacedMods: LoadoutSourceMod[] = [],
  mainHeroes: readonly string[] = [],
) => buildLoadout({ mods, friendPlacedModIds, displacedMods, mainHeroes });

const downloads = (...names: string[]) =>
  names.map((name) => ({ name, url: `https://files.example/${name}` }));

const vpk = (archive: string, path: string, isSelected: boolean): ModFile => ({
  name: path.split(/[\\/]/).at(-1) ?? path,
  path,
  size: 1,
  is_selected: isSelected,
  archive_name: archive,
});

const tree = (...files: ModFile[]): ModFileTree => ({
  files,
  total_files: files.length,
  has_multiple_files: files.length > 1,
});

describe("buildLoadout", () => {
  it("keeps catalog mods and drops local, native-source and wip ids", () => {
    const { loadout } = build([
      makeMod("100"),
      makeMod("snd-200", { isAudio: true }),
      makeMod("local-550e8400-e29b-41d4-a716-446655440000"),
      makeMod(`source-${"a".repeat(64)}`),
      makeMod("wip-300"),
    ]);
    expect(loadout.heroes).toEqual([
      {
        heroKey: "Haze",
        mods: [
          { remoteId: "100", submissionType: "mod" },
          { remoteId: "snd-200", submissionType: "sound" },
        ],
      },
    ]);
  });

  it("publishes skins only, leaving out hero sounds and extras", () => {
    const { loadout } = build([
      makeMod("100"),
      makeMod("101", { category: ModCategory.ABILITY_SOUNDS }),
      makeMod("102", { detectedContent: "sound" }),
      makeMod("103", { category: ModCategory.WEAPON_SOUNDS }),
    ]);
    expect(loadout.heroes).toEqual([
      { heroKey: "Haze", mods: [{ remoteId: "100", submissionType: "mod" }] },
    ]);
  });

  it("leaves out mods a friend placed", () => {
    const { loadout } = build(
      [makeMod("100"), makeMod("101")],
      new Set(["101"]),
    );
    expect(loadout.heroes[0]?.mods.map((mod) => mod.remoteId)).toEqual(["100"]);
  });

  it("keeps publishing the user's own skin while a friend's skin replaces it", () => {
    const { loadout } = build(
      [makeMod("101"), makeMod("300", { heroOverride: "Wraith" })],
      new Set(["101"]),
      [makeMod("100", { status: ModStatus.Downloaded })],
    );
    expect(loadout.heroes).toEqual([
      { heroKey: "Haze", mods: [{ remoteId: "100", submissionType: "mod" }] },
      { heroKey: "Wraith", mods: [{ remoteId: "300", submissionType: "mod" }] },
    ]);
  });

  it("only publishes installed mods", () => {
    const { loadout } = build([
      makeMod("100", { status: ModStatus.Downloaded }),
      makeMod("101"),
    ]);
    expect(loadout.heroes[0]?.mods.map((mod) => mod.remoteId)).toEqual(["101"]);
  });

  it("lists file names of the selected downloads, never urls", () => {
    const { loadout } = build([
      makeMod("100", {
        selectedDownloads: downloads("b.zip", "a.zip", "a.zip"),
      }),
      makeMod("101", { selectedDownloads: [] }),
    ]);
    const [first, second] = loadout.heroes[0]?.mods ?? [];
    expect(first?.selectedFiles).toEqual(["a.zip", "b.zip"]);
    expect(second).not.toHaveProperty("selectedFiles");
    expect(JSON.stringify(loadout)).not.toContain("https://");
  });

  describe("for a mod from before file picks were recorded", () => {
    const selectedFilesOf = (overrides: Partial<LoadoutSourceMod>) =>
      build([makeMod("100", overrides)]).loadout.heroes[0]?.mods[0]
        ?.selectedFiles;

    it("lists the offered archives its installed tree selects, with their VPK choice", () => {
      const { loadout } = build([
        makeMod("100", {
          downloads: downloads("red.zip", "blue.zip", "green.zip"),
          installedFileTree: tree(
            vpk("red.zip", "red.zip/a.vpk", false),
            vpk("blue.zip", "blue.zip/a.vpk", true),
            vpk("blue.zip", "blue.zip/b.vpk", false),
            vpk("green.zip", "green.zip/a.vpk", false),
          ),
        }),
      ]);

      expect(loadout.heroes[0]?.mods[0]).toEqual({
        remoteId: "100",
        submissionType: "mod",
        selectedFiles: ["blue.zip"],
        selectedVpks: [{ archive: "blue.zip", path: "a.vpk" }],
      });
    });

    it("lists the only file it offers", () => {
      expect(selectedFilesOf({ downloads: downloads("only.zip") })).toEqual([
        "only.zip",
      ]);
    });

    it("lists nothing when several files are offered and the tree cannot tell which is on", () => {
      const offered = downloads("a.zip", "b.zip", "c.zip");
      for (const installedFileTree of [
        undefined,
        tree(vpk("", "a.vpk", true), vpk("b.zip", "b.zip/a.vpk", false)),
        tree(vpk("renamed.zip", "renamed.zip/a.vpk", true)),
        tree(vpk("a.zip", "a.zip/a.vpk", false)),
      ]) {
        expect(
          selectedFilesOf({ downloads: offered, installedFileTree }),
        ).toBeUndefined();
      }
    });

    it("keeps a recorded pick, even an empty one, over the installed tree", () => {
      const legacy = {
        downloads: downloads("a.zip", "b.zip"),
        installedFileTree: tree(vpk("b.zip", "b.zip/a.vpk", true)),
      };
      expect(
        selectedFilesOf({ ...legacy, selectedDownloads: downloads("a.zip") }),
      ).toEqual(["a.zip"]);
      expect(
        selectedFilesOf({ ...legacy, selectedDownloads: [] }),
      ).toBeUndefined();
    });
  });

  it("lists the VPKs ticked in selected archives that hold several, by path inside the archive", () => {
    const { loadout } = build([
      makeMod("100", {
        selectedDownloads: downloads("variants.zip", "single.zip"),
        installedFileTree: tree(
          vpk("variants.zip", "variants.zip/Red\\pak01_dir.vpk", true),
          vpk("variants.zip", "variants.zip/Blue\\pak01_dir.vpk", false),
          vpk("variants.zip", "variants.zip/Alt/pak02_dir.vpk", true),
          vpk("single.zip", "single.zip/pak01_dir.vpk", true),
          vpk("old.zip", "old.zip/a.vpk", true),
          vpk("old.zip", "old.zip/b.vpk", true),
        ),
      }),
    ]);
    expect(loadout.heroes[0]?.mods[0]?.selectedVpks).toEqual([
      { archive: "variants.zip", path: "Alt/pak02_dir.vpk" },
      { archive: "variants.zip", path: "Red/pak01_dir.vpk" },
    ]);
    expect(loadoutSchema.safeParse(loadout).success).toBe(true);
  });

  it("leaves out a VPK choice the loadout limits would cut short", () => {
    const many = Array.from({ length: 21 }, (_, i) =>
      vpk("variants.zip", `${i}.vpk`, true),
    );
    const long = [
      vpk("variants.zip", `${"x".repeat(252)}.vpk`, true),
      vpk("variants.zip", "b.vpk", true),
    ];
    const { loadout } = build(
      [many, long].map((files, i) =>
        makeMod(`${100 + i}`, {
          selectedDownloads: downloads("variants.zip"),
          installedFileTree: tree(...files),
        }),
      ),
    );
    for (const mod of loadout.heroes[0]?.mods ?? []) {
      expect(mod).not.toHaveProperty("selectedVpks");
      expect(mod.selectedFiles).toEqual(["variants.zip"]);
    }
  });

  it("is deterministic whatever the input order", () => {
    const mods = [
      makeMod("300", { heroOverride: "Wraith" }),
      makeMod("200"),
      makeMod("100"),
      makeMod("150", { heroOverride: "Wraith" }),
    ];
    const forward = build(mods).loadout;
    const backward = build(
      mods.map((_, index) => mods[mods.length - 1 - index]),
    ).loadout;
    expect(forward).toEqual(backward);
    expect(forward.heroes.map((hero) => hero.heroKey)).toEqual([
      "Haze",
      "Wraith",
    ]);
    expect(forward.heroes[1]?.mods.map((mod) => mod.remoteId)).toEqual([
      "150",
      "300",
    ]);
    expect(loadoutsEqual(forward, backward)).toBe(true);
  });

  it("returns an empty heroes list when nothing is shareable", () => {
    const result = build([
      makeMod("local-550e8400-e29b-41d4-a716-446655440000"),
    ]);
    expect(result.loadout).toEqual({ version: "1", heroes: [] });
    expect(result.dropped).toEqual({ heroes: 0, mods: 0 });
    expect(loadoutSchema.safeParse(result.loadout).success).toBe(true);
  });

  it("publishes only the main heroes' skins when any are picked", () => {
    const mods = [makeMod("100"), makeMod("300", { heroOverride: "Wraith" })];
    const result = build(mods, new Set(), [], ["Wraith"]);
    expect(result.loadout.heroes).toEqual([
      { heroKey: "Wraith", mods: [{ remoteId: "300", submissionType: "mod" }] },
    ]);
    expect(result.dropped).toEqual({ heroes: 0, mods: 0 });

    const none = build(mods, new Set(), [], ["Abrams"]);
    expect(none.loadout).toEqual({ version: "1", heroes: [] });
    expect(loadoutsEqual(none.loadout, result.loadout)).toBe(false);
  });

  it("truncates to the per-hero cap and reports the drop", () => {
    const mods = Array.from({ length: MAX_LOADOUT_MODS_PER_HERO + 3 }, (_, i) =>
      makeMod(`${1000 + i}`),
    );
    const { loadout, dropped } = build(mods);
    expect(loadout.heroes[0]?.mods).toHaveLength(MAX_LOADOUT_MODS_PER_HERO);
    expect(loadout.heroes[0]?.mods[0]?.remoteId).toBe("1000");
    expect(dropped).toEqual({ heroes: 0, mods: 3 });
    expect(loadoutSchema.safeParse(loadout).success).toBe(true);
  });

  it("truncates to the hero cap in hero key order", () => {
    const mods = Array.from({ length: MAX_LOADOUT_HEROES + 2 }, (_, i) =>
      makeMod(`${1000 + i}`, {
        heroOverride: `Hero${String(i).padStart(3, "0")}`,
      }),
    );
    const { loadout, dropped } = build(mods);
    expect(loadout.heroes).toHaveLength(MAX_LOADOUT_HEROES);
    expect(loadout.heroes.at(-1)?.heroKey).toBe("Hero063");
    expect(dropped).toEqual({ heroes: 2, mods: 2 });
    expect(loadoutSchema.safeParse(loadout).success).toBe(true);
  });

  it("truncates to the byte cap", () => {
    const names = downloads(
      ...Array.from({ length: 20 }, (_, i) => `${i}`.padEnd(255, "x")),
    );
    const mods = Array.from({ length: MAX_LOADOUT_MODS_PER_HERO }, (_, i) =>
      makeMod(`${1000 + i}`, { selectedDownloads: names }),
    );
    const { loadout, dropped } = build(mods);
    const parsed = loadoutSchema.safeParse(loadout);
    expect(parsed.success).toBe(true);
    expect(
      new TextEncoder().encode(JSON.stringify(loadout)).length,
    ).toBeLessThanOrEqual(MAX_LOADOUT_BYTES);
    expect(dropped.mods).toBeGreaterThan(0);
    expect(dropped.mods + (loadout.heroes[0]?.mods.length ?? 0)).toBe(
      MAX_LOADOUT_MODS_PER_HERO,
    );
  });

  it("drops VPK choices before dropping a mod to fit the byte cap", () => {
    const files = Array.from({ length: 20 }, (_, i) =>
      vpk("variants.zip", `Variant ${i}/${"x".repeat(40)}.vpk`, true),
    );
    const mods = Array.from({ length: 20 }, (_, i) =>
      makeMod(`${1000 + i}`, {
        selectedDownloads: downloads("variants.zip"),
        installedFileTree: tree(...files),
      }),
    );
    const { loadout, dropped } = build(mods);
    expect(dropped).toEqual({ heroes: 0, mods: 0 });
    expect(loadout.heroes[0]?.mods).toHaveLength(20);
    for (const mod of loadout.heroes[0]?.mods ?? []) {
      expect(mod).not.toHaveProperty("selectedVpks");
    }
    expect(loadoutSchema.safeParse(loadout).success).toBe(true);
  });
});

const withPicks = (
  mods: LoadoutSourceMod[],
  ownPicks: ReadonlyMap<string, LoadoutSourceMod | null>,
  displacedMods: LoadoutSourceMod[] = [],
  mainHeroes: readonly string[] = [],
) =>
  buildLoadout({
    mods,
    friendPlacedModIds: new Set(["999"]),
    displacedMods,
    mainHeroes,
    ownPicks,
  }).loadout.heroes;
const picked = makeMod("200", { status: ModStatus.Downloaded });

describe("buildLoadout with skins picked in game", () => {
  it("publishes the pick as the hero's skin, over the installed and the displaced one", () => {
    expect(
      withPicks(
        [makeMod("100"), makeMod("300", { heroOverride: "Wraith" })],
        new Map([["Haze", picked]]),
        [makeMod("101", { status: ModStatus.Downloaded })],
      ),
    ).toEqual([
      { heroKey: "Haze", mods: [{ remoteId: "200", submissionType: "mod" }] },
      { heroKey: "Wraith", mods: [{ remoteId: "300", submissionType: "mod" }] },
    ]);
  });

  it("publishes no skin for a hero picked back to the default look", () => {
    expect(
      withPicks([makeMod("100")], new Map([["Haze", null]]), [
        makeMod("101", { status: ModStatus.Downloaded }),
      ]),
    ).toEqual([]);
  });

  it("adds a hero that had no skin, inside the roster only, and never republishes a friend's skin", () => {
    expect(withPicks([], new Map([["Haze", picked]]))).toEqual([
      { heroKey: "Haze", mods: [{ remoteId: "200", submissionType: "mod" }] },
    ]);
    expect(withPicks([], new Map([["Haze", picked]]), [], ["Wraith"])).toEqual(
      [],
    );
    expect(withPicks([], new Map([["Haze", makeMod("999")]]))).toEqual([]);
  });
});

describe("shownOwnPicks", () => {
  const mods = [
    makeMod("200", { status: ModStatus.Downloaded }),
    { ...makeMod("201"), usesCriticalPaths: true },
  ];
  const heroesOf = (
    picks: { heroKey: string; remoteId: string | null }[],
    status: Parameters<typeof shownOwnPicks>[2],
  ) => [...shownOwnPicks(picks, mods, status).keys()];

  it("counts a pick until the next match is known, and once it shows", () => {
    const picks = [
      { heroKey: "Haze", remoteId: "200" },
      { heroKey: "Wraith", remoteId: null },
    ];
    expect(heroesOf(picks, null)).toEqual(["Haze", "Wraith"]);
    expect(heroesOf(picks, { kind: "inUse" })).toEqual(["Haze", "Wraith"]);
    expect(
      heroesOf(picks, {
        kind: "applied",
        heroes: ["Wraith"],
        at: 1,
        hideout: { kind: "ready" },
      }),
    ).toEqual(["Wraith"]);
  });

  it("leaves out a pick the next match refused or that can never go on", () => {
    expect(
      heroesOf([{ heroKey: "Haze", remoteId: "200" }], {
        kind: "refused",
        reason: "tooLarge",
      }),
    ).toEqual([]);
    expect(
      heroesOf([{ heroKey: "Haze", remoteId: "200" }], { kind: "failed" }),
    ).toEqual([]);
    expect(
      heroesOf(
        [
          { heroKey: "Haze", remoteId: "201" },
          { heroKey: "Wraith", remoteId: "gone" },
        ],
        null,
      ),
    ).toEqual([]);
  });
});

const outside = (
  mods: LoadoutSourceMod[],
  mainHeroes: readonly string[],
  friendPlacedModIds: ReadonlySet<string> = new Set(),
  displacedMods: LoadoutSourceMod[] = [],
) =>
  heroesOutsideRoster({ mods, friendPlacedModIds, displacedMods, mainHeroes });

describe("heroesOutsideRoster", () => {
  it("lists the heroes whose skins the roster keeps from squads, none while the roster is empty", () => {
    const mods = [makeMod("100"), makeMod("300", { heroOverride: "Wraith" })];
    expect(outside(mods, [])).toEqual([]);
    expect(outside(mods, ["Wraith"])).toEqual(["Haze"]);
  });

  it("counts only skins the user could share on a known hero, including one a friend's skin took off", () => {
    expect(
      outside(
        [
          makeMod("100", { heroOverride: "Abrams" }),
          makeMod("200", { heroOverride: "Not A Hero" }),
          makeMod("local-550e8400-e29b-41d4-a716-446655440000"),
          makeMod("wip-300", { heroOverride: "Seven" }),
          makeMod("400", { heroOverride: "Wraith" }),
        ],
        ["Wraith"],
        new Set(["100"]),
        [
          makeMod("500", {
            heroOverride: "Mina",
            status: ModStatus.Downloaded,
          }),
        ],
      ),
    ).toEqual(["Mina"]);
  });
});

describe("loadoutsEqual", () => {
  it("detects changes in mods, type and files", () => {
    const base = build([makeMod("100")]).loadout;
    expect(loadoutsEqual(base, build([makeMod("100")]).loadout)).toBe(true);
    expect(loadoutsEqual(base, build([makeMod("101")]).loadout)).toBe(false);
    expect(
      loadoutsEqual(base, build([makeMod("100", { isAudio: true })]).loadout),
    ).toBe(false);
    expect(
      loadoutsEqual(
        base,
        build([makeMod("100", { selectedDownloads: downloads("a.zip") })])
          .loadout,
      ),
    ).toBe(false);
    expect(loadoutsEqual(base, { version: "1", heroes: [] })).toBe(false);

    const variant = (selected: boolean) =>
      build([
        makeMod("100", {
          selectedDownloads: downloads("a.zip"),
          installedFileTree: tree(
            vpk("a.zip", "red.vpk", selected),
            vpk("a.zip", "blue.vpk", !selected),
          ),
        }),
      ]).loadout;
    expect(loadoutsEqual(variant(true), variant(true))).toBe(true);
    expect(loadoutsEqual(variant(true), variant(false))).toBe(false);
  });
});
