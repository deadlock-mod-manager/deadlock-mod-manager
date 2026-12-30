import { writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { ModFileTree } from "../../src/types/mods";
import { readPersistedDocument } from "./observations";
import { ALPHA, prepareInstalledProfiles } from "./profile-fixtures";
import { buildSyntheticVpk } from "./vpk";
import type { CreatedWorld } from "./world";

/**
 * One Grey Talon skin split across two archives, both switched on, next to two
 * Haze skins that replace the same model and are on together.
 */
export const heroSkinMods = {
  talon: { id: "local-talon-archer", name: "E2E Talon Archer" },
  hazeOne: { id: "local-haze-one", name: "E2E Haze One" },
  hazeTwo: { id: "local-haze-two", name: "E2E Haze Two" },
  voice: { id: "local-voice", name: "E2E Voice", hero: "E2E Echo" },
};

const payload = (modId: string): Buffer =>
  buildSyntheticVpk([
    {
      path: modId.startsWith("local-haze")
        ? "models/heroes_staging/haze/haze.vmdl_c"
        : `models/${modId}.vmdl_c`,
      contents: `model from ${modId}\n`,
    },
  ]);

const talonArchives = ["gt_archer_model.zip", "gt_archer_sounds.zip"];

const talonVariant = {
  installedFileTree: {
    files: talonArchives.map((archive, index) => ({
      name: `pak0${index + 1}_dir.vpk`,
      path: `pak0${index + 1}_dir.vpk`,
      size: 1024,
      is_selected: true,
      archive_name: archive,
    })),
    total_files: talonArchives.length,
    has_multiple_files: true,
  } satisfies ModFileTree,
  activeVariantArchive: talonArchives.join(","),
};

export const prepareHeroSkinsWorld = async (world: CreatedWorld) => {
  const { talon, voice } = heroSkinMods;
  const fixtures = new Map(
    Object.values(heroSkinMods).map((mod) => [mod.id, mod]),
  );
  await prepareInstalledProfiles(
    world,
    [{ profile: ALPHA, modIds: [...fixtures.keys()], payload }],
    ALPHA.id,
  );
  const persisted = z
    .object({ state: z.record(z.string(), z.json()), version: z.number() })
    .parse(await readPersistedDocument(world.directory));
  const mods = z
    .array(z.object({ remoteId: z.string() }).catchall(z.json()))
    .parse(persisted.state.localMods);
  for (const mod of mods) {
    mod.name = fixtures.get(mod.remoteId)?.name ?? mod.remoteId;
    if (mod.remoteId === voice.id) {
      mod.category = "VOs";
      mod.heroOverride = voice.hero;
      continue;
    }
    const hero = mod.remoteId === talon.id ? "Grey Talon" : "Haze";
    mod.hero = hero;
    mod.detectedHero = hero;
    if (mod.remoteId === talon.id) Object.assign(mod, talonVariant);
  }
  const profiles = z
    .record(z.string(), z.record(z.string(), z.json()))
    .parse(persisted.state.profiles);
  profiles[ALPHA.id] = { ...profiles[ALPHA.id], mods };
  persisted.state = {
    ...persisted.state,
    localMods: mods,
    profiles,
    experimentalFeatures: { squads: false },
    featureHints: {
      enabled: true,
      startedAt: Date.now() - 24 * 60 * 60 * 1000,
      // The sidebar mounts on startup and can claim the session's only tip
      // before WebDriver reaches Hero Skins.
      retired: {
        "performance-configs": true,
        "server-picker": true,
        "server-browser": true,
        foundry: true,
      },
    },
    foundry3dPreviewEnabled: false,
  };
  await writeFile(
    path.join(world.configuration.roots.appData, "state.json"),
    JSON.stringify({ "local-config": JSON.stringify(persisted) }),
  );
};
