import { describe, expect, it } from "bun:test";
import {
  applyDownloadTimeSelection,
  deriveActiveArchiveNames,
  deriveActiveVariantCount,
  deriveReusableFilesForArchive,
  disabledVpkSelection,
  friendFileSelection,
  getQueuedDownloads,
  requiresFileSelection,
  vpkPathInArchive,
  withUnlistedActiveArchives,
} from "@/lib/mods/mod-variants";
import type {
  LocalMod,
  ModDownloadItem,
  ModFile,
  ModFileTree,
} from "@/types/mods";
import type { ProfileVpkSnapshot, VpkManifestEntry } from "@/types/profiles";

const file = (
  name: string,
  isSelected: boolean,
  archiveName = "",
): ModFile => ({
  name,
  path: `/addons/${name}`,
  size: 1024,
  is_selected: isSelected,
  archive_name: archiveName,
});

const mod = (values: Partial<LocalMod>): LocalMod =>
  ({
    remoteId: "1",
    name: "Test Mod",
    ...values,
  }) as LocalMod;

const withTree = (files: ModFile[], rest: Partial<LocalMod> = {}): LocalMod =>
  mod({
    installedFileTree: {
      files,
      total_files: files.length,
      has_multiple_files: files.length > 1,
    },
    ...rest,
  });

const needsSelection = (files: ModFile[]) =>
  requiresFileSelection({
    files,
    total_files: files.length,
    has_multiple_files: files.length > 1,
  });

describe("requiresFileSelection", () => {
  it("installs single-VPK downloads without another file choice", () => {
    expect(needsSelection([file("base.vpk", true, "base.zip")])).toBe(false);
    expect(
      needsSelection([
        file("base.vpk", true, "base.zip"),
        file("effects.vpk", true, "effects.zip"),
      ]),
    ).toBe(false);
  });

  it("offers selection when a chosen archive contains multiple VPKs", () => {
    expect(
      needsSelection([
        file("base.vpk", true, "base.zip"),
        file("blue.vpk", true, "variants.zip"),
        file("red.vpk", true, "variants.zip"),
      ]),
    ).toBe(true);
  });

  it("preserves selection for local and legacy trees without archive names", () => {
    expect(
      needsSelection([file("base.vpk", true), file("extra.vpk", true)]),
    ).toBe(true);
  });
});

describe("deriveActiveArchiveNames", () => {
  it("collects the archives of the selected files", () => {
    const names = deriveActiveArchiveNames(
      withTree([
        file("pak01_dir.vpk", true, "red.zip"),
        file("pak02_dir.vpk", true, "blue.zip"),
        file("pak03_dir.vpk", false, "green.zip"),
      ]),
    );

    expect([...names]).toEqual(["red.zip", "blue.zip"]);
  });

  it("falls back to stored archives when the tree has no archive names", () => {
    const names = deriveActiveArchiveNames(
      withTree([file("pak01_dir.vpk", true)], {
        activeVariantArchive: "red.zip,blue.zip",
      }),
    );

    expect([...names]).toEqual(["red.zip", "blue.zip"]);
  });

  it("ignores retained downloads when the tree already lists files", () => {
    const names = deriveActiveArchiveNames(
      withTree([file("pak01_dir.vpk", true)], {
        activeVariantArchive: "",
        selectedDownloads: [
          { name: "red.zip" },
          { name: "blue.zip" },
        ] as LocalMod["selectedDownloads"],
      }),
    );

    expect([...names]).toEqual([]);
  });

  it("uses retained downloads only when no file tree exists", () => {
    const names = deriveActiveArchiveNames(
      mod({
        selectedDownloads: [
          { name: "red.zip" },
        ] as LocalMod["selectedDownloads"],
      }),
    );

    expect([...names]).toEqual(["red.zip"]);
  });

  it("returns nothing once every file is deselected", () => {
    const names = deriveActiveArchiveNames(
      withTree([file("pak01_dir.vpk", false, "red.zip")], {
        activeVariantArchive: "red.zip",
        selectedDownloads: [
          { name: "red.zip" },
        ] as LocalMod["selectedDownloads"],
      }),
    );

    expect([...names]).toEqual([]);
  });
});

describe("deriveActiveVariantCount", () => {
  it("counts distinct active archives", () => {
    expect(
      deriveActiveVariantCount(
        withTree([
          file("pak01_dir.vpk", true, "red.zip"),
          file("pak02_dir.vpk", true, "red.zip"),
          file("pak03_dir.vpk", true, "blue.zip"),
        ]),
      ),
    ).toBe(2);
  });

  it("counts enabled files when archives are unknown", () => {
    expect(
      deriveActiveVariantCount(
        withTree([file("pak01_dir.vpk", true), file("pak02_dir.vpk", true)]),
      ),
    ).toBe(2);
  });

  it("falls back to installed vpks for mods without a file tree", () => {
    expect(
      deriveActiveVariantCount(mod({ installedVpks: ["pak25_dir.vpk"] })),
    ).toBe(1);
  });

  it("returns zero once every file is deselected", () => {
    expect(
      deriveActiveVariantCount(
        withTree([file("pak01_dir.vpk", false, "red.zip")], {
          activeVariantArchive: "red.zip",
          installedVpks: ["pak01_dir.vpk"],
        }),
      ),
    ).toBe(0);
  });

  it("returns zero for mods with no variant information at all", () => {
    expect(deriveActiveVariantCount(mod({ installedVpks: [] }))).toBe(0);
  });
});

const tree = (files: ModFile[]) => ({
  files,
  total_files: files.length,
  has_multiple_files: files.length > 1,
});

const downloads = (...names: string[]): ModDownloadItem[] =>
  names.map((name) => ({
    url: name,
    size: 1024,
    name,
    createdAt: null,
    updatedAt: null,
    md5Checksum: null,
  }));

describe("withUnlistedActiveArchives", () => {
  it("adds a row for an active archive the live list no longer has", () => {
    const rows = withUnlistedActiveArchives(
      downloads("common.zip", "pack_4c5d6.zip"),
      new Set(["common.zip", "pack_1a2b3.zip"]),
    );
    expect(rows.map((d) => d.name)).toEqual([
      "common.zip",
      "pack_4c5d6.zip",
      "pack_1a2b3.zip",
    ]);
  });
});

describe("getQueuedDownloads", () => {
  it("returns the picked variants rather than every file offered", () => {
    const queued = getQueuedDownloads(
      mod({
        downloads: downloads("red.zip", "blue.zip", "green.zip"),
        selectedDownloads: downloads("red.zip"),
      }),
    );

    expect(queued.map((d) => d.name)).toEqual(["red.zip"]);
  });

  it("falls back to every file the mod offers when no selection was saved", () => {
    const queued = getQueuedDownloads(
      mod({ downloads: downloads("red.zip", "blue.zip") }),
    );

    expect(queued.map((d) => d.name)).toEqual(["red.zip", "blue.zip"]);
  });
});

describe("applyDownloadTimeSelection", () => {
  it("keeps only the files of the archive picked during download", () => {
    const result = applyDownloadTimeSelection(
      mod({
        downloads: downloads("red.zip", "blue.zip"),
        selectedDownloads: downloads("red.zip"),
      }),
      tree([
        file("pak01_dir.vpk", true, "red.zip"),
        file("pak02_dir.vpk", true, "blue.zip"),
      ]),
    );

    expect(result?.files.map((f) => f.is_selected)).toEqual([true, false]);
  });

  it("selects every file of the picked archive", () => {
    const result = applyDownloadTimeSelection(
      mod({
        downloads: downloads("red.zip", "blue.zip"),
        selectedDownloads: downloads("red.zip"),
      }),
      tree([
        file("pak01_dir.vpk", true, "red.zip"),
        file("pak02_dir.vpk", true, "red.zip"),
      ]),
    );

    expect(result?.files.map((f) => f.is_selected)).toEqual([true, true]);
  });

  it("falls back to the active variant archive", () => {
    const result = applyDownloadTimeSelection(
      mod({
        downloads: downloads("red.zip", "blue.zip"),
        activeVariantArchive: "blue.zip",
      }),
      tree([
        file("pak01_dir.vpk", true, "red.zip"),
        file("pak02_dir.vpk", true, "blue.zip"),
      ]),
    );

    expect(result?.files.map((f) => f.is_selected)).toEqual([false, true]);
  });

  it("defers to the file selector when the mod only had one download", () => {
    expect(
      applyDownloadTimeSelection(
        mod({
          downloads: downloads("red.zip"),
          selectedDownloads: downloads("red.zip"),
        }),
        tree([
          file("pak01_dir.vpk", true, "red.zip"),
          file("pak02_dir.vpk", true, "red.zip"),
        ]),
      ),
    ).toBeNull();
  });

  it("defers to the file selector when the stored archive is gone", () => {
    expect(
      applyDownloadTimeSelection(
        mod({
          downloads: downloads("red.zip", "blue.zip"),
          selectedDownloads: downloads("green.zip"),
        }),
        tree([
          file("pak01_dir.vpk", true, "red.zip"),
          file("pak02_dir.vpk", true, "blue.zip"),
        ]),
      ),
    ).toBeNull();
  });

  it("defers to the file selector when the files carry no archive names", () => {
    expect(
      applyDownloadTimeSelection(
        mod({
          downloads: downloads("red.zip", "blue.zip"),
          selectedDownloads: downloads("red.zip"),
        }),
        tree([file("pak01_dir.vpk", true), file("pak02_dir.vpk", true)]),
      ),
    ).toBeNull();
  });
});

const upload = (
  url: string,
  md5Checksum: string | null = null,
  name = "blue.zip",
): ModDownloadItem => ({
  url,
  size: 1024,
  name,
  createdAt: null,
  updatedAt: null,
  md5Checksum,
});

describe("deriveReusableFilesForArchive", () => {
  const blue = file("pak01_dir.vpk", false, "blue.zip");
  const red = file("pak02_dir.vpk", true, "red.zip");
  const reusable = (
    stored: ModDownloadItem | undefined,
    live: ModDownloadItem,
    files = [blue, red],
  ) =>
    deriveReusableFilesForArchive(
      withTree(files, { selectedDownloads: stored ? [stored] : [] }),
      live,
    );

  it("reuses the archive's own files when the stored upload is the live one", () => {
    expect(reusable(upload("dl/1", "aaa"), upload("dl/1", "aaa"))).toEqual([
      blue,
    ]);
  });

  it("checks the stored upload with the archive's name, not the first one", () => {
    const mod = withTree([blue, red], {
      selectedDownloads: [
        upload("dl/9", null, "red.zip"),
        upload("dl/1", null, "blue.zip"),
      ],
    });
    expect(deriveReusableFilesForArchive(mod, upload("dl/1"))).toEqual([blue]);
  });

  it("fetches an archive with no recorded upload", () => {
    expect(reusable(undefined, upload("dl/1"))).toEqual([]);
  });

  it("fetches a replaced upload with a new URL", () => {
    expect(reusable(upload("dl/1"), upload("dl/2"))).toEqual([]);
  });

  it("fetches an upload whose checksum changed under the same URL", () => {
    expect(reusable(upload("dl/1", "aaa"), upload("dl/1", "bbb"))).toEqual([]);
  });

  it("compares URLs alone when either upload has no checksum", () => {
    expect(reusable(upload("dl/1"), upload("dl/1", "bbb"))).toEqual([blue]);
    expect(reusable(upload("dl/1", "aaa"), upload("dl/1"))).toEqual([blue]);
  });

  it("fetches when a tree entry has no archive, since it may be this archive's", () => {
    const legacy = file("pak03_dir.vpk", true);
    expect(
      reusable(upload("dl/1"), upload("dl/1"), [blue, red, legacy]),
    ).toEqual([]);
  });
});

describe("vpkPathInArchive", () => {
  it.each([
    [
      "an extracted archive, with Windows separators",
      "skin.zip",
      "Blue\\pak01_dir.vpk",
      "Blue/pak01_dir.vpk",
    ],
    [
      "an archive listing",
      "skin.zip",
      "Blue/pak01_dir.vpk",
      "Blue/pak01_dir.vpk",
    ],
    [
      "a prepared download, prefixed with its archive",
      "skin.zip",
      "skin.zip/Blue\\pak01_dir.vpk",
      "Blue/pak01_dir.vpk",
    ],
    [
      "a carried selection",
      "skin.zip",
      "skin.zip/Blue/pak01_dir.vpk",
      "Blue/pak01_dir.vpk",
    ],
    ["a loose VPK download", "pak01_dir.vpk", "pak01_dir.vpk", "pak01_dir.vpk"],
    [
      "a staged loose VPK",
      "pak01_dir.vpk",
      "pak01_dir.vpk/pak01_dir.vpk",
      "pak01_dir.vpk",
    ],
    [
      "a folder that only starts like its archive",
      "skin.zip",
      "skin.zipped/pak01_dir.vpk",
      "skin.zipped/pak01_dir.vpk",
    ],
  ])("reads %s", (_form, archive, path, expected) => {
    expect(vpkPathInArchive({ archive_name: archive, path })).toBe(expected);
  });
});

const vpk = (archive: string, path: string): ModFile => ({
  name: path,
  path,
  size: 1,
  is_selected: true,
  archive_name: archive,
});

const downloaded = (...files: ModFile[]): ModFileTree => ({
  files,
  total_files: files.length,
  has_multiple_files: files.length > 1,
});

const picked = (tree: ModFileTree | null) =>
  tree?.files.filter((f) => f.is_selected).map((f) => f.path) ?? null;

describe("friendFileSelection", () => {
  const variants = downloaded(
    vpk("skin.zip", "skin.zip/Red\\pak01_dir.vpk"),
    vpk("skin.zip", "skin.zip/Blue\\pak01_dir.vpk"),
    vpk("extra.zip", "extra.zip/pak02_dir.vpk"),
  );

  it("ticks the friend's VPKs in the archives they name and the lone VPK of any other", () => {
    expect(
      picked(
        friendFileSelection(variants, {
          selectedVpks: [{ archive: "skin.zip", path: "blue/PAK01_DIR.vpk" }],
        }),
      ),
    ).toEqual(["skin.zip/Blue\\pak01_dir.vpk", "extra.zip/pak02_dir.vpk"]);
  });

  it("guesses nothing when a pick between several VPKs is missing or matches none", () => {
    expect(friendFileSelection(variants, {})).toBeNull();
    expect(
      friendFileSelection(variants, {
        selectedVpks: [{ archive: "skin.zip", path: "Green/pak01_dir.vpk" }],
      }),
    ).toBeNull();
    expect(
      friendFileSelection(variants, {
        selectedVpks: [{ archive: "extra.zip", path: "pak02_dir.vpk" }],
      }),
    ).toBeNull();
  });

  it("keeps to the archives the friend selected when any of them is on disk", () => {
    const library = downloaded(
      vpk("a.zip", "a.zip/a.vpk"),
      vpk("b.zip", "b.zip/b.vpk"),
      vpk("extras.zip", "extras.zip/one.vpk"),
      vpk("extras.zip", "extras.zip/two.vpk"),
    );
    expect(
      picked(
        friendFileSelection(library, {
          selectedFiles: ["b.zip", "extras.zip"],
          selectedVpks: [{ archive: "extras.zip", path: "two.vpk" }],
        }),
      ),
    ).toEqual(["b.zip/b.vpk", "extras.zip/two.vpk"]);
    expect(
      picked(
        friendFileSelection(downloaded(vpk("a.zip", "a.zip/a.vpk")), {
          selectedFiles: ["renamed.zip"],
        }),
      ),
    ).toEqual(["a.zip/a.vpk"]);
    expect(
      picked(
        friendFileSelection(
          downloaded(vpk("a.zip", "a.zip/a.vpk"), vpk("", "loose.vpk")),
          { selectedFiles: ["a.zip"] },
        ),
      ),
    ).toEqual(["a.zip/a.vpk", "loose.vpk"]);
  });
});

// A downloaded mod whose archives were cleaned up keeps one of its three
// variants as the one it last had on.
const HAZE = ["battle", "noultmusic", "sad"].map(
  (variant) => `731215_pak36-${variant}-52d51_dir.vpk`,
);
const entry = (
  overrides: Partial<VpkManifestEntry> = {},
): VpkManifestEntry => ({
  enabled: false,
  shard: 1,
  currentVpks: [],
  disabledVpks: ["731215_pak36-battle-52d51_dir.vpk"],
  originalVpkNames: ["pak36-battle-52d51_dir.vpk"],
  ...overrides,
});
const snapshot = (
  modEntry: VpkManifestEntry | undefined,
  filenames: readonly string[] = HAZE,
): Pick<ProfileVpkSnapshot, "manifest" | "files"> => ({
  manifest: {
    version: 1,
    mods: modEntry ? { "731215": modEntry } : {},
  },
  files: filenames.map((filename) => ({
    shard: 1,
    filename,
    locator: filename,
  })),
});

describe("disabledVpkSelection", () => {
  it("selects only the VPKs the mod last had on, without their prefix", () => {
    expect(disabledVpkSelection("731215", snapshot(entry()))).toEqual({
      files: [
        {
          name: "pak36-battle-52d51_dir.vpk",
          path: "pak36-battle-52d51_dir.vpk",
          size: 0,
          is_selected: true,
          archive_name: "",
        },
      ],
      total_files: 1,
      has_multiple_files: false,
    });
  });

  it("gives nothing for an enabled, unknown, or emptied entry, or a file gone from the profile", () => {
    for (const unusable of [
      snapshot(entry({ enabled: true })),
      snapshot(undefined),
      snapshot(entry({ disabledVpks: [] })),
      snapshot(entry(), HAZE.slice(1)),
      snapshot(entry({ disabledVpks: ["999_pak36-battle-52d51_dir.vpk"] }), [
        "999_pak36-battle-52d51_dir.vpk",
      ]),
    ]) {
      expect(disabledVpkSelection("731215", unusable)).toBeUndefined();
    }
  });
});
