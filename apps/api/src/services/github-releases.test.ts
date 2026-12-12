import { describe, expect, test } from "bun:test";
import type { GitHubAsset, GitHubRelease } from "../types/github-releases";
import {
  parseReleaseAsset,
  transformReleaseAssets,
} from "./release-asset-policy";

const createAsset = (name: string): GitHubAsset => ({
  name,
  download_count: 1,
  browser_download_url: `https://example.test/${name}`,
  size: 10,
  content_type: "application/octet-stream",
});

const createRelease = (assets: GitHubAsset[]): GitHubRelease => ({
  tag_name: "v1.2.3",
  name: "1.2.3",
  body: "Release notes",
  published_at: "2026-08-27T00:00:00Z",
  assets,
  draft: false,
  prerelease: false,
});

describe("GitHubReleasesService runtime policy", () => {
  test("distinguishes Wry and CEF assets", () => {
    expect(parseReleaseAsset("deadlock-mod-manager.flatpak")?.runtime).toBe(
      "wry",
    );
    expect(parseReleaseAsset("deadlock-mod-manager-cef.flatpak")?.runtime).toBe(
      "cef",
    );
    expect(
      parseReleaseAsset("deadlock-mod-manager_1.2.3_amd64-cef.deb")?.runtime,
    ).toBe("cef");
  });

  test("lists the Apple Silicon dmg but not the macOS updater archive", () => {
    const release = createRelease([
      createAsset("latest-macos.json"),
      createAsset("Deadlock.Mod.Manager_1.2.3_aarch64.dmg"),
      createAsset("Deadlock.Mod.Manager_1.2.3_aarch64.app.tar.gz"),
      createAsset("Deadlock.Mod.Manager_1.2.3_aarch64.app.tar.gz.sig"),
    ]);

    const downloads = transformReleaseAssets(release);

    expect(downloads).toHaveLength(1);
    expect(downloads[0]).toMatchObject({
      platform: "macos",
      architecture: "arm64",
      installerType: "dmg",
    });
  });

  test("lists published CEF assets without requiring release metadata", () => {
    const release = createRelease([
      createAsset("deadlock-mod-manager-cef.flatpak"),
      createAsset("deadlock-mod-manager-cef-setup.exe"),
    ]);

    const downloads = transformReleaseAssets(release);

    expect(downloads.map((download) => download.runtime)).toEqual([
      "cef",
      "cef",
    ]);
  });

  test("lists CEF targets after the Wry default", () => {
    const release = createRelease([
      createAsset("deadlock-mod-manager-cef.flatpak"),
      createAsset("deadlock-mod-manager.flatpak"),
      createAsset(
        "deadlock-mod-manager-cef-linux-x86_64-flatpak.verified.json",
      ),
    ]);

    const downloads = transformReleaseAssets(release);

    expect(downloads).toHaveLength(2);
    expect(downloads.map((download) => download.runtime)).toEqual([
      "wry",
      "cef",
    ]);
    expect(downloads[1]?.installerType).toBe("flatpak");
  });

  test("labels the portable executable and excludes the Store installer", () => {
    const release = createRelease([
      createAsset("Deadlock Mod Manager_1.0.0_x64-portable.exe"),
      createAsset("Deadlock Mod Manager_1.0.0_x64-portable.exe.sig"),
      createAsset("Deadlock Mod Manager_1.0.0_x64-store.exe"),
      createAsset("Deadlock Mod Manager_1.0.0_x64-store.exe.sig"),
      createAsset("DMM-setup.exe"),
      createAsset("DMM-setup.exe.sig"),
      createAsset("DMM.msi"),
    ]);

    const downloads = transformReleaseAssets(release);

    expect(
      downloads.map((download) => [download.filename, download.installerType]),
    ).toEqual([
      ["Deadlock Mod Manager_1.0.0_x64-portable.exe", "portable"],
      ["Deadlock Mod Manager_1.0.0_x64-portable.exe.sig", "sig"],
      ["DMM-setup.exe", "exe"],
      ["DMM-setup.exe.sig", "sig"],
      ["DMM.msi", "msi"],
    ]);
  });
});
