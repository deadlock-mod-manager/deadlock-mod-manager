import { describe, expect, it, mock } from "bun:test";
import { type LocalMod, type ModFileTree, ModStatus } from "@/types/mods";

let treeOnDisk: ModFileTree;
let readFails = false;
mock.module("@/lib/mods/read-mod-file-tree", () => ({
  readModFileTree: async () => {
    if (readFails) throw new Error("No mod folder");
    return treeOnDisk;
  },
}));
mock.module("@/lib/tauri-commands", () => ({
  getProfileVpkSnapshot: async () => undefined,
}));

const {
  clearChosenTrees,
  rememberChosenTree,
  squadSkinResolver,
  squadSkinTree,
} = await import("./squad-skin-tree");

const mod: LocalMod = {
  id: "fixture",
  remoteId: "42",
  name: "Yamato Remodel",
  description: null,
  remoteUrl: "https://gamebanana.com/mods/42",
  category: "Skins",
  likes: 0,
  author: "Fixture",
  modAuthorId: null,
  downloadable: true,
  tags: [],
  images: [],
  hero: null,
  isAudio: false,
  isMap: false,
  audioUrl: null,
  downloadCount: 0,
  isNSFW: false,
  isObsolete: false,
  isBlacklisted: false,
  blacklistReason: null,
  blacklistedAt: null,
  blacklistedBy: null,
  filesUpdatedAt: null,
  metadata: null,
  dependencies: null,
  overrides: null,
  createdAt: null,
  updatedAt: null,
  remoteAddedAt: new Date(0),
  remoteUpdatedAt: new Date(0),
  status: ModStatus.Downloaded,
};

const variant = (path: string) => ({
  name: "pak01_dir.vpk",
  path,
  size: 1,
  is_selected: true,
  archive_name: "skin.zip",
});

const archive = (name: string) => ({
  name,
  url: `https://files.example/${name}`,
  size: 1,
  createdAt: null,
  updatedAt: null,
  md5Checksum: null,
});

const selected = (tree: ModFileTree | null) =>
  tree?.files.filter((f) => f.is_selected).map((f) => f.path) ?? null;

const file = (name: string, archiveName: string) => ({
  name,
  path: name,
  size: 1,
  is_selected: true,
  archive_name: archiveName,
});

const SINGLE_FILE: ModFileTree = {
  files: [file("pak01_dir.vpk", "")],
  total_files: 1,
  has_multiple_files: false,
};

const ARCHIVED_VARIANTS: ModFileTree = {
  files: [file("a.vpk", "base.zip"), file("b.vpk", "base.zip")],
  total_files: 2,
  has_multiple_files: true,
};

const VARIANTS: ModFileTree = {
  files: [
    variant("skin.zip/Red/pak01_dir.vpk"),
    variant("skin.zip/Blue/pak01_dir.vpk"),
  ],
  total_files: 2,
  has_multiple_files: true,
};

const RED: ModFileTree = {
  ...VARIANTS,
  files: VARIANTS.files.map((f) => ({
    ...f,
    is_selected: f.path.includes("Red"),
  })),
};

describe("picking a squad skin's files unattended", () => {
  // Several archives offered and one chosen: the user's own mod gets every VPK in it.
  const downloaded: LocalMod = {
    ...mod,
    downloads: [archive("skin.zip"), archive("other.zip")],
    selectedDownloads: [archive("skin.zip")],
  };
  const BLUE = [{ archive: "skin.zip", path: "Blue/pak01_dir.vpk" }];

  it("ticks every VPK of the chosen archive for the user's own mod, as before", async () => {
    treeOnDisk = VARIANTS;
    for (const own of [
      { ...downloaded, installedFileTree: VARIANTS },
      downloaded,
    ]) {
      expect(
        selected(await squadSkinTree(own, undefined, undefined, undefined)),
      ).toEqual(["skin.zip/Red/pak01_dir.vpk", "skin.zip/Blue/pak01_dir.vpk"]);
    }
  });

  it("leaves a friend's skin to the user when no pick between its VPKs was shared, stored tree or not", async () => {
    treeOnDisk = VARIANTS;
    for (const shared of [
      { ...downloaded, installedFileTree: VARIANTS },
      downloaded,
    ]) {
      expect(await squadSkinTree(shared, undefined, {}, undefined)).toBeNull();
      expect(
        selected(
          await squadSkinTree(
            shared,
            undefined,
            { selectedVpks: BLUE },
            undefined,
          ),
        ),
      ).toEqual(["skin.zip/Blue/pak01_dir.vpk"]);
    }
  });

  it("installs only the archives a friend selected, even when every archive holds one VPK", async () => {
    const singles: ModFileTree = {
      files: [
        { ...variant("skin.zip/pak01_dir.vpk"), archive_name: "skin.zip" },
        { ...variant("other.zip/pak01_dir.vpk"), archive_name: "other.zip" },
      ],
      total_files: 2,
      has_multiple_files: true,
    };
    treeOnDisk = singles;
    for (const shared of [
      { ...downloaded, installedFileTree: singles },
      downloaded,
    ]) {
      expect(
        selected(
          await squadSkinTree(
            shared,
            undefined,
            { selectedFiles: ["other.zip"] },
            undefined,
          ),
        ),
      ).toEqual(["other.zip/pak01_dir.vpk"]);
    }
  });

  it("puts the user's own pick before the friend's", async () => {
    expect(
      await squadSkinTree(
        { ...downloaded, installedFileTree: VARIANTS },
        undefined,
        { selectedVpks: BLUE },
        RED,
      ),
    ).toBe(RED);
    expect(
      await squadSkinTree(
        {
          ...downloaded,
          installedFileTree: RED,
          installedVpks: ["pak01-red_dir.vpk"],
        },
        undefined,
        { selectedVpks: BLUE },
        undefined,
      ),
    ).toBe(RED);
  });

  it("puts on the version the user chose for their own skin, unless it was installed before", async () => {
    // One archive, so no download-time choice picks the VPK.
    const own = {
      ...mod,
      downloads: [archive("skin.zip")],
      installedFileTree: VARIANTS,
    };
    expect(
      await squadSkinTree(own, undefined, undefined, undefined),
    ).toBeNull();
    expect(await squadSkinTree(own, undefined, undefined, RED)).toBe(RED);
    const installedBefore = {
      ...own,
      installedVpks: ["pak01-blue_dir.vpk"],
    };
    expect(
      await squadSkinTree(installedBefore, undefined, undefined, RED),
    ).toBe(VARIANTS);
  });

  it("brings the user's own skin back with the version they chose, as when a friend's skin comes off", async () => {
    const own = {
      ...mod,
      remoteId: "own-skin",
      downloads: [archive("skin.zip")],
      installedFileTree: VARIANTS,
    };
    rememberChosenTree(own.remoteId, RED);
    expect(await squadSkinResolver(null).resolveSquadSkinTree(own)).toBe(RED);
    clearChosenTrees();
    expect(
      await squadSkinResolver("profile_b").resolveSquadSkinTree(own),
    ).toBeNull();
  });
});

const names = (tree: ModFileTree | null) =>
  tree?.files.filter((f) => f.is_selected).map((f) => f.name) ?? null;

describe("a squad skin whose download cannot be read", () => {
  const snapshot = {
    manifest: {
      version: 1,
      mods: {
        "42": {
          enabled: false,
          shard: 1,
          currentVpks: [],
          disabledVpks: ["42_red_dir.vpk"],
          originalVpkNames: ["red_dir.vpk"],
        },
      },
    },
    files: ["42_red_dir.vpk", "42_blue_dir.vpk"].map((filename) => ({
      shard: 1,
      filename,
      locator: filename,
    })),
  };
  const EMPTY: ModFileTree = {
    files: [],
    total_files: 0,
    has_multiple_files: false,
  };
  const own = (tree: typeof snapshot | undefined) =>
    squadSkinTree(mod, tree, undefined, undefined);

  it("puts back the VPK the profile kept disabled", async () => {
    for (const fails of [true, false]) {
      readFails = fails;
      treeOnDisk = EMPTY;
      expect(names(await own(snapshot))).toEqual(["red_dir.vpk"]);
    }
    readFails = false;
  });

  it("keeps a readable tree and a needed file choice, and gives nothing without a usable entry", async () => {
    treeOnDisk = SINGLE_FILE;
    expect(await own(snapshot)).toBe(SINGLE_FILE);
    treeOnDisk = ARCHIVED_VARIANTS;
    expect(await own(snapshot)).toBeNull();
    readFails = true;
    expect(await own(undefined)).toBeNull();
    expect(await own({ ...snapshot, files: [] })).toBeNull();
    readFails = false;
  });

  it("gives nothing when no file is selected, as the next-match overlay reads it", async () => {
    treeOnDisk = {
      ...SINGLE_FILE,
      files: [{ ...file("pak01_dir.vpk", ""), is_selected: false }],
    };
    expect(await own(snapshot)).toBeNull();
  });
});
