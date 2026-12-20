import { describe, expect, it } from "bun:test";
import { type LocalMod, ModStatus } from "@/types/mods";
import { combineDownloads, skinDownload } from "./download-progress";

const MB = 1024 * 1024;

const mod = (
  status: ModStatus,
  ...sizes: number[]
): Pick<LocalMod, "status" | "downloads"> => ({
  status,
  downloads: sizes.map((size, index) => ({
    name: `file-${index}.zip`,
    url: `https://files.example/${index}`,
    size,
    createdAt: null,
    updatedAt: null,
    md5Checksum: null,
  })),
});

describe("squad skin download progress", () => {
  it("reads the bytes from the skin's whole download and counts a finished one as whole", () => {
    expect(
      skinDownload(mod(ModStatus.Downloading, 5 * MB, 5 * MB), 45),
    ).toEqual({ percent: 45, doneBytes: 4.5 * MB, totalBytes: 10 * MB });
    expect(skinDownload(mod(ModStatus.Extracting, 2 * MB), 80).percent).toBe(
      100,
    );
    expect(skinDownload(mod(ModStatus.Downloaded, 2 * MB), undefined)).toEqual({
      percent: 100,
      doneBytes: 2 * MB,
      totalBytes: 2 * MB,
    });
    expect(skinDownload(undefined, undefined)).toEqual({
      percent: 0,
      doneBytes: 0,
      totalBytes: 0,
    });
  });

  it("weighs several skins by size, and by percent alone once a size is unknown", () => {
    const small = skinDownload(mod(ModStatus.Downloaded, 1 * MB), undefined);
    const large = skinDownload(mod(ModStatus.Downloading, 3 * MB), 0);
    expect(combineDownloads([small, large])).toEqual({
      percent: 25,
      doneBytes: 1 * MB,
      totalBytes: 4 * MB,
    });

    const unsized = skinDownload(mod(ModStatus.Downloading), 50);
    expect(combineDownloads([small, unsized])).toEqual({
      percent: 75,
      doneBytes: 0,
      totalBytes: 0,
    });
    expect(combineDownloads([]).percent).toBe(0);
  });
});
