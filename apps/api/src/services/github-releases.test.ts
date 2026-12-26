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
  test("recognizes CEF-only releases and the portable Windows archive", () => {
    const release = createRelease([
      createAsset("DMM_x64-setup.exe"),
      createAsset("DMM_x64-setup.exe.sig"),
      createAsset("DMM_x64-store.exe"),
      createAsset("DMM_amd64.deb"),
      createAsset("DMM-1.x86_64.rpm"),
      createAsset("DMM_amd64.AppImage"),
      createAsset("DMM_amd64.AppImage.sig"),
      createAsset("deadlock-mod-manager.flatpak"),
      createAsset("DMM_aarch64-cef.dmg"),
      createAsset("DMM_x64-portable.zip"),
      createAsset("DMM_x64-portable.zip.sig"),
    ]);

    const downloads = transformReleaseAssets(release);

    expect(downloads).toHaveLength(10);
    expect(downloads.every((download) => download.runtime === "cef")).toBe(
      true,
    );
    expect(downloads).toContainEqual(
      expect.objectContaining({
        filename: "DMM_x64-portable.zip",
        platform: "windows",
        architecture: "x64",
        installerType: "portable",
      }),
    );
    expect(downloads).toContainEqual(
      expect.objectContaining({
        filename: "DMM_x64-portable.zip.sig",
        installerType: "sig",
      }),
    );
    expect(downloads).toContainEqual(
      expect.objectContaining({
        filename: "DMM_amd64.AppImage",
        platform: "linux",
        architecture: "x64",
        installerType: "appimage",
      }),
    );
    expect(downloads).toContainEqual(
      expect.objectContaining({
        filename: "DMM_amd64.AppImage.sig",
        installerType: "sig",
      }),
    );
  });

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

  test("recognizes CEF and older Apple Silicon DMGs and omits the updater archive", () => {
    const release = createRelease([
      createAsset("latest-macos.json"),
      createAsset("Deadlock.Mod.Manager_1.2.3_aarch64.dmg"),
      createAsset("Deadlock.Mod.Manager_1.2.3_aarch64-cef.dmg"),
      createAsset("Deadlock.Mod.Manager_1.2.3_aarch64.app.tar.gz"),
      createAsset("Deadlock.Mod.Manager_1.2.3_aarch64.app.tar.gz.sig"),
    ]);

    const downloads = transformReleaseAssets(release);

    expect(downloads).toHaveLength(2);
    expect(downloads).toMatchObject([
      {
        platform: "macos",
        architecture: "arm64",
        installerType: "dmg",
        runtime: "cef",
      },
      {
        platform: "macos",
        architecture: "arm64",
        installerType: "dmg",
        runtime: "wry",
      },
    ]);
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

  test("lists CEF downloads before the Wry alternatives", () => {
    const release = createRelease([
      createAsset("deadlock-mod-manager.flatpak"),
      createAsset("deadlock-mod-manager-setup.exe"),
      createAsset("deadlock-mod-manager-cef.flatpak"),
      createAsset("deadlock-mod-manager-cef-setup.exe"),
      createAsset(
        "deadlock-mod-manager-cef-linux-x86_64-flatpak.verified.json",
      ),
    ]);

    const downloads = transformReleaseAssets(release);

    expect(downloads.map((download) => download.runtime)).toEqual([
      "cef",
      "cef",
      "wry",
      "wry",
    ]);
    expect(
      downloads.filter((download) => download.installerType === "flatpak"),
    ).toHaveLength(2);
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
