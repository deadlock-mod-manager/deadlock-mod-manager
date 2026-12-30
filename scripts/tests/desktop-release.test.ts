import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

interface Platform {
  signature: string;
  url: string;
}

interface Metadata {
  version: string;
  platforms: Record<string, Platform>;
}

const repository = "https://github.com/example/dmm";
const deb = "Deadlock.Mod.Manager_2.0.0_amd64.deb";
const rpm = "Deadlock.Mod.Manager-2.0.0-1.x86_64.rpm";
const appimage = "Deadlock.Mod.Manager_2.0.0_amd64.AppImage";
const setup = "Deadlock.Mod.Manager_2.0.0_x64-setup.exe";
const flatpak = "deadlock-mod-manager.flatpak";

const releaseAssets = [
  { id: 1, name: "latest.json" },
  { id: 2, name: deb },
  { id: 3, name: rpm },
  { id: 4, name: setup },
  { id: 5, name: flatpak },
  { id: 6, name: `${deb}.sig`, signature: "deb-signature" },
  { id: 7, name: `${rpm}.sig`, signature: "rpm-signature" },
  { id: 8, name: `${setup}.sig`, signature: "installer-signature\n" },
  { id: 9, name: "Other-setup.exe.sig", signature: "unrelated" },
  { id: 10, name: "latest-cef.json" },
  { id: 11, name: "DMM-portable.zip" },
  { id: 12, name: "DMM-store.exe" },
  { id: 13, name: "DMM-portable.exe" },
  { id: 14, name: "DMM-portable.exe.sig", signature: "wrong-signature" },
  { id: 15, name: appimage },
  { id: 16, name: `${appimage}.sig`, signature: "appimage-signature" },
].map((asset) => ({
  id: asset.id,
  name: asset.name,
  signature: asset.signature,
  url: `https://api.github.com/repos/example/dmm/releases/assets/${asset.id}`,
  browser_download_url: `${repository}/releases/download/untagged-draft/${asset.name}`,
}));

const yaml = readFileSync(
  new URL(
    "../../.github/actions/update-latest-json/action.yml",
    import.meta.url,
  ),
  "utf8",
).replaceAll("\r\n", "\n");
const script = yaml
  .split("        script: |\n")[1]
  ?.replace(/^          /gm, "");
if (!script) throw new Error("Missing metadata action script");

async function generateMetadata(
  tag: string,
  assets = releaseAssets,
  buildsLinux = true,
) {
  const uploaded = new Map<string, string>();
  const deleted: number[] = [];
  await runInNewContext(`(async () => {${script}})()`, {
    Buffer,
    console: { log: () => {} },
    process: {
      env: {
        RELEASE_ID: "42",
        VERSION: tag,
        APP_VERSION: "2.0.0",
        BUILDS_LINUX: String(buildsLinux),
      },
    },
    context: { repo: { owner: "example", repo: "dmm" } },
    github: {
      rest: {
        repos: {
          getRelease: async () => ({ data: { assets } }),
          getReleaseAsset: async ({ asset_id }: { asset_id: number }) => ({
            data: Buffer.from(
              assets.find((asset) => asset.id === asset_id)?.signature ?? "",
            ),
          }),
          deleteReleaseAsset: async ({ asset_id }: { asset_id: number }) => {
            deleted.push(asset_id);
          },
          uploadReleaseAsset: async ({
            name,
            data,
          }: {
            name: string;
            data: Buffer;
          }) => {
            uploaded.set(name, data.toString());
          },
        },
      },
    },
  });
  const primary = uploaded.get("latest.json");
  if (!primary) throw new Error("Missing latest.json");
  expect(uploaded.get("latest-cef.json")).toBe(primary);
  const metadata: Metadata = JSON.parse(primary);
  return { metadata, deleted };
}

for (const tag of ["nightly", "v2.0.0"]) {
  test(`both ${tag} feeds target the signed installers, using published filenames instead of draft URLs`, async () => {
    const { metadata, deleted } = await generateMetadata(tag);
    expect(deleted).toEqual([1, 10]);
    expect(metadata.version).toBe("2.0.0");
    for (const [target, name, signature] of [
      ["windows-x86_64", setup, "installer-signature"],
      ["windows-x86_64-nsis", setup, "installer-signature"],
      ["linux-x86_64", deb, "deb-signature"],
      ["linux-x86_64-deb", deb, "deb-signature"],
      ["linux-x86_64-rpm", rpm, "rpm-signature"],
      ["linux-x86_64-appimage", appimage, "appimage-signature"],
      ["linux-x86_64-flatpak", flatpak, ""],
    ]) {
      expect(metadata.platforms[target]).toEqual({
        signature,
        url: `${repository}/releases/download/${tag}/${name}`,
      });
    }
  });
}

test.each([
  [deb, "Expected one .deb"],
  [rpm, "Expected one .rpm"],
  [appimage, "Expected one .AppImage"],
  [setup, "Expected one -setup.exe"],
  [flatpak, "Missing Flatpak"],
  [`${setup}.sig`, `Missing updater signature for ${setup}`],
  [`${deb}.sig`, `Missing updater signature for ${deb}`],
  [`${rpm}.sig`, `Missing updater signature for ${rpm}`],
  [`${appimage}.sig`, `Missing updater signature for ${appimage}`],
])("updater rejects a release missing %s", async (name, reason) => {
  await expect(
    generateMetadata(
      "nightly",
      releaseAssets.filter((asset) => asset.name !== name),
    ),
  ).rejects.toThrow(reason);
});

for (const name of [setup, deb, rpm, appimage]) {
  test(`updater rejects an empty signature for ${name}`, async () => {
    await expect(
      generateMetadata(
        "v2.0.0",
        releaseAssets.map((asset) =>
          asset.name === `${name}.sig` ? { ...asset, signature: " \n" } : asset,
        ),
      ),
    ).rejects.toThrow(`Empty updater signature for ${name}`);
  });
}

test("updater rejects ambiguous installers", async () => {
  await expect(
    generateMetadata("nightly", [
      ...releaseAssets,
      { ...releaseAssets[3], id: 20, name: "Other-setup.exe" },
    ]),
  ).rejects.toThrow("Expected one -setup.exe");
});

test("updater rejects an untagged draft download path", async () => {
  await expect(generateMetadata("untagged-draft")).rejects.toThrow(
    "Invalid updater download tag",
  );
});

test("a Windows-only nightly publishes both feeds with only Windows targets", async () => {
  const { metadata } = await generateMetadata(
    "nightly",
    releaseAssets.filter((asset) => asset.name.startsWith(setup)),
    false,
  );
  expect(Object.keys(metadata.platforms).sort()).toEqual([
    "windows-x86_64",
    "windows-x86_64-nsis",
  ]);
});
