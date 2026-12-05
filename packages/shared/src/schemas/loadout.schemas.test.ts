import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  type LoadoutHero,
  type LoadoutMod,
  loadoutSchema,
  MAX_LOADOUT_BYTES,
  MAX_LOADOUT_HEROES,
  MAX_LOADOUT_MODS_PER_HERO,
  steamId64Schema,
} from "./loadout.schemas";
import { submissionTypeSchema } from "./profile.schemas";

const sync10LoadoutSchema = z
  .object({
    version: z.literal("1"),
    heroes: z
      .array(
        z.object({
          heroKey: z.string().trim().min(1).max(64),
          mods: z
            .array(
              z.object({
                remoteId: z.string().min(1).max(32),
                submissionType: submissionTypeSchema,
                selectedFiles: z
                  .array(z.string().min(1).max(255))
                  .max(20)
                  .optional(),
              }),
            )
            .max(MAX_LOADOUT_MODS_PER_HERO),
        }),
      )
      .max(MAX_LOADOUT_HEROES),
  })
  .refine(
    (loadout) =>
      new Set(loadout.heroes.map((hero) => hero.heroKey)).size ===
      loadout.heroes.length,
  )
  .refine(
    (loadout) =>
      new TextEncoder().encode(JSON.stringify(loadout)).length <=
      MAX_LOADOUT_BYTES,
  );

const variantMod = (vpkCount: number, pathLength = 12) => ({
  remoteId: "1",
  submissionType: "mod",
  selectedFiles: ["variants.zip"],
  selectedVpks: Array.from({ length: vpkCount }, (_, index) => ({
    archive: "variants.zip",
    path: `${index}`.padStart(pathLength, "v"),
  })),
});

const withMods = (mods: object[]) => ({
  version: "1",
  heroes: [{ heroKey: "haze", mods }],
});

const hero = (heroKey: string, modCount = 1): LoadoutHero => ({
  heroKey,
  mods: Array.from({ length: modCount }, (_, index) => ({
    remoteId: String(index + 1),
    submissionType: "mod",
  })),
});

describe("loadout caps", () => {
  it.each([
    [
      "too many heroes",
      Array.from({ length: MAX_LOADOUT_HEROES + 1 }, (_, i) => hero(`h${i}`)),
    ],
    [
      "too many mods on one hero",
      [hero("haze", MAX_LOADOUT_MODS_PER_HERO + 1)],
    ],
    ["a repeated hero", [hero("haze"), hero("haze")]],
  ])("rejects %s", (_, heroes) => {
    expect(loadoutSchema.safeParse({ version: "1", heroes }).success).toBe(
      false,
    );
  });

  it("accepts a loadout at the hero and mod limits", () => {
    const heroes = Array.from({ length: MAX_LOADOUT_HEROES }, (_, i) =>
      hero(`h${i}`, i === 0 ? MAX_LOADOUT_MODS_PER_HERO : 1),
    );
    expect(loadoutSchema.safeParse({ version: "1", heroes }).success).toBe(
      true,
    );
  });

  it("rejects a loadout over the byte cap even when array caps hold", () => {
    const longFiles = Array.from({ length: 20 }, () => "a".repeat(255));
    const mod = {
      remoteId: "1",
      submissionType: "mod",
      selectedFiles: longFiles,
    };
    const mods = Array.from({ length: MAX_LOADOUT_MODS_PER_HERO }, () => mod);
    const result = loadoutSchema.safeParse({
      version: "1",
      heroes: [{ heroKey: "haze", mods }],
    });
    expect(result.success).toBe(false);
    expect(JSON.stringify(mods).length).toBeGreaterThan(MAX_LOADOUT_BYTES);
  });
});

describe("selectedVpks", () => {
  it("keeps the VPKs chosen inside an archive", () => {
    const parsed = loadoutSchema.parse(withMods([variantMod(2)]));
    expect(parsed.heroes[0]?.mods[0]?.selectedVpks).toEqual(
      variantMod(2).selectedVpks,
    );
  });

  it("rejects more than 20 VPKs on one mod", () => {
    expect(loadoutSchema.safeParse(withMods([variantMod(21)])).success).toBe(
      false,
    );
  });

  it("still parses a sync.10 loadout without the field", () => {
    const parsed = loadoutSchema.parse(withMods(hero("haze").mods));
    expect(parsed.heroes[0]?.mods[0]).not.toHaveProperty("selectedVpks");
  });

  it("is stripped by the sync.10 schema, which then accepts the loadout", () => {
    const parsed = sync10LoadoutSchema.parse(withMods([variantMod(2)]));
    expect(parsed.heroes[0]?.mods[0]).not.toHaveProperty("selectedVpks");
    expect(parsed.heroes[0]?.mods[0]?.selectedFiles).toEqual(["variants.zip"]);
  });

  it("counts toward the byte cap that the sync.10 schema checks after stripping", () => {
    const mods = Array.from({ length: 10 }, () => variantMod(20, 100));
    expect(loadoutSchema.safeParse(withMods(mods)).success).toBe(false);
    expect(sync10LoadoutSchema.safeParse(withMods(mods)).success).toBe(true);
  });
});

describe("mod fields", () => {
  const modWith = (fields: Partial<LoadoutMod>) =>
    withMods([{ remoteId: "1", submissionType: "mod", ...fields }]);
  const accepts = (fields: Partial<LoadoutMod>) =>
    loadoutSchema.safeParse(modWith(fields)).success;

  it("takes only catalog mod ids", () => {
    expect(accepts({ remoteId: "734479" })).toBe(true);
    expect(accepts({ remoteId: "snd-42" })).toBe(true);
    for (const remoteId of ["wip-1", "local-1", "../1", "0", "1 "]) {
      expect(accepts({ remoteId })).toBe(false);
    }
  });

  it("takes file names, rejecting paths and control characters", () => {
    expect(accepts({ selectedFiles: ["Skin v1.2..final (blue).zip"] })).toBe(
      true,
    );
    for (const name of ["a/b.zip", "a\\b.zip", "..", ".", "a\nb.zip"]) {
      expect(accepts({ selectedFiles: [name] })).toBe(false);
      expect(
        accepts({ selectedVpks: [{ archive: name, path: "pak01_dir.vpk" }] }),
      ).toBe(false);
    }
  });

  it("takes a nested path inside an archive that stays inside it", () => {
    expect(
      accepts({
        selectedVpks: [
          { archive: "skin.zip", path: "blue/v1..2/PAK01_DIR.vpk" },
        ],
      }),
    ).toBe(true);
    for (const path of [
      "../pak01_dir.vpk",
      "blue/../../pak01_dir.vpk",
      "/pak01_dir.vpk",
      "blue\\pak01_dir.vpk",
      "blue/pak01\u0000.vpk",
    ]) {
      expect(accepts({ selectedVpks: [{ archive: "skin.zip", path }] })).toBe(
        false,
      );
    }
  });
});

describe("Steam ID", () => {
  it.each(["76561198000000001x", "12345", "7656119800000000a", ""])(
    "rejects %j",
    (value) => {
      expect(steamId64Schema.safeParse(value).success).toBe(false);
    },
  );
});
