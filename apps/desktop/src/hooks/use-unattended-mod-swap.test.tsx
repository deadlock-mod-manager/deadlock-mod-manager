import { describe, expect, it, mock } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as tauriCore from "@tauri-apps/api/core";
import { renderToStaticMarkup } from "react-dom/server";
import type { GuardedCommand } from "@/lib/game-guard";
import { type LocalMod, type ModFileTree, ModStatus } from "@/types/mods";

const GUARDED: ReadonlySet<string> = new Set([
  "install_mod",
  "copy_selected_vpks_from_archive",
]);

mock.module("@tauri-apps/api/core", () => ({
  ...tauriCore,
  invoke: async (command: string) => {
    if (GUARDED.has(command)) {
      throw { kind: "gameRunning", message: "Game is running" };
    }
    throw new Error(`Unexpected command ${command}`);
  },
}));
mock.module("@/lib/plugins", () => ({ getPlugins: () => [] }));
mock.module("@/lib/analytics", () => ({
  analytics: {},
  trackInstallOptions: <T,>(_mod: LocalMod, options: T) => options,
}));
mock.module("@/components/providers/alert-dialog", () => ({
  useConfirm: () => async () => false,
}));
mock.module("@/components/providers/model-conflict", () => ({
  useModelConflictPrompt: () => async () => null,
}));
let treeOnDisk: ModFileTree;
let readFails = false;
mock.module("@/lib/mods/read-mod-file-tree", () => ({
  readModFileTree: async () => {
    if (readFails) throw new Error("No mod folder");
    return treeOnDisk;
  },
}));

const { silentFileTree, silentFileTreeOrDisabled, useUnattendedModSwap } =
  await import("./use-unattended-mod-swap");
const { setGameGuardPrompt } = await import("@/lib/game-guard");
const { usePersistedStore } = await import("@/lib/store");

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

const renderSwap = (options?: { refuseIfGameRunning: boolean }) => {
  const swaps: ReturnType<typeof useUnattendedModSwap>[] = [];
  const Probe = () => {
    swaps.push(useUnattendedModSwap(options));
    return null;
  };
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <Probe />
    </QueryClientProvider>,
  );
  const swap = swaps[0];
  if (!swap) throw new Error("useUnattendedModSwap did not render");
  return swap;
};

const promptedWhilePuttingOn = async (
  tree: ModFileTree,
  options?: { refuseIfGameRunning: boolean },
) => {
  const prompted: GuardedCommand[] = [];
  setGameGuardPrompt(async (command) => {
    prompted.push(command);
    return false;
  });
  const installed = await renderSwap(options).installMod(
    mod,
    tree,
    { analyticsEntryPoint: "library", analyticsOperationKind: "randomize" },
    { id: usePersistedStore.getState().activeProfileId, folder: null },
  );
  setGameGuardPrompt(null);
  return { installed, prompted };
};

describe("putting a mod on unattended while the game runs", () => {
  it.each([
    ["install_mod", SINGLE_FILE],
    ["copy_selected_vpks_from_archive", ARCHIVED_VARIANTS],
  ] as const)(
    "offers the launch randomizer the game guard override at %s",
    async (command, tree) => {
      expect(await promptedWhilePuttingOn(tree)).toEqual({
        installed: false,
        prompted: [command],
      });
    },
  );

  it.each([SINGLE_FILE, ARCHIVED_VARIANTS])(
    "never prompts for squad skins",
    async (tree) => {
      expect(
        await promptedWhilePuttingOn(tree, { refuseIfGameRunning: true }),
      ).toEqual({ installed: false, prompted: [] });
    },
  );
});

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

describe("picking a mod's files unattended", () => {
  const VARIANTS: ModFileTree = {
    files: [
      variant("skin.zip/Red/pak01_dir.vpk"),
      variant("skin.zip/Blue/pak01_dir.vpk"),
    ],
    total_files: 2,
    has_multiple_files: true,
  };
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
      expect(selected(await silentFileTree(own))).toEqual([
        "skin.zip/Red/pak01_dir.vpk",
        "skin.zip/Blue/pak01_dir.vpk",
      ]);
    }
  });

  it("leaves a friend's skin to the user when no pick between its VPKs was shared, stored tree or not", async () => {
    treeOnDisk = VARIANTS;
    for (const shared of [
      { ...downloaded, installedFileTree: VARIANTS },
      downloaded,
    ]) {
      expect(await silentFileTree(shared, undefined, {})).toBeNull();
      expect(
        selected(
          await silentFileTree(shared, undefined, { selectedVpks: BLUE }),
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
          await silentFileTree(shared, undefined, {
            selectedFiles: ["other.zip"],
          }),
        ),
      ).toEqual(["other.zip/pak01_dir.vpk"]);
    }
  });

  it("puts the user's own pick before the friend's", async () => {
    const red: ModFileTree = {
      ...VARIANTS,
      files: VARIANTS.files.map((f) => ({
        ...f,
        is_selected: f.path.includes("Red"),
      })),
    };
    expect(
      await silentFileTree(
        { ...downloaded, installedFileTree: VARIANTS },
        undefined,
        { selectedVpks: BLUE, chosen: red },
      ),
    ).toBe(red);
    expect(
      await silentFileTree(
        {
          ...downloaded,
          installedFileTree: red,
          installedVpks: ["pak01-red_dir.vpk"],
        },
        undefined,
        { selectedVpks: BLUE },
      ),
    ).toBe(red);
  });

  it("puts on the version the user chose for their own skin, unless it was installed before", async () => {
    const red: ModFileTree = {
      ...VARIANTS,
      files: VARIANTS.files.map((f) => ({
        ...f,
        is_selected: f.path.includes("Red"),
      })),
    };
    // One archive, so no download-time choice picks the VPK.
    const own = {
      ...mod,
      downloads: [archive("skin.zip")],
      installedFileTree: VARIANTS,
    };
    expect(await silentFileTree(own)).toBeNull();
    expect(await silentFileTree(own, undefined, undefined, red)).toBe(red);
    const installedBefore = {
      ...own,
      installedVpks: ["pak01-blue_dir.vpk"],
    };
    expect(
      await silentFileTree(installedBefore, undefined, undefined, red),
    ).toBe(VARIANTS);
  });
});

const names = (tree: ModFileTree | null) =>
  tree?.files.filter((f) => f.is_selected).map((f) => f.name) ?? null;

describe("silentFileTreeOrDisabled", () => {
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

  it("puts back the VPK the profile kept disabled when the download cannot be read", async () => {
    for (const fails of [true, false]) {
      readFails = fails;
      treeOnDisk = EMPTY;
      expect(names(await silentFileTreeOrDisabled(mod, snapshot))).toEqual([
        "red_dir.vpk",
      ]);
    }
    readFails = false;
  });

  it("keeps a readable tree and a needed file choice, and gives nothing without a usable entry", async () => {
    treeOnDisk = SINGLE_FILE;
    expect(await silentFileTreeOrDisabled(mod, snapshot)).toBe(SINGLE_FILE);
    treeOnDisk = ARCHIVED_VARIANTS;
    expect(await silentFileTreeOrDisabled(mod, snapshot)).toBeNull();
    readFails = true;
    expect(await silentFileTreeOrDisabled(mod, undefined)).toBeNull();
    expect(
      await silentFileTreeOrDisabled(mod, { ...snapshot, files: [] }),
    ).toBeNull();
    readFails = false;
  });

  it("gives nothing when no file is selected, as the next-match overlay reads it", async () => {
    treeOnDisk = {
      ...SINGLE_FILE,
      files: [{ ...file("pak01_dir.vpk", ""), is_selected: false }],
    };
    expect(await silentFileTreeOrDisabled(mod, snapshot)).toBeNull();
  });
});
