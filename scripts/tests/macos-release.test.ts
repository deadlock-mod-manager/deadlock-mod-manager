import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";

function script(file: string, marker: string) {
  const yaml = readFileSync(
    new URL("../../.github/" + file, import.meta.url),
    "utf8",
  ).replaceAll("\r\n", "\n");
  const source = yaml.split(marker)[1]?.split("script: |\n")[1];
  if (!source) throw new Error(`Missing script for ${marker}`);
  return `(async () => {${source}})()`;
}

const context = { repo: { owner: "example", repo: "dmm" } };

async function upload(tag: string, signature = "signed") {
  const assets = new Map<string, Buffer>();
  const dmg = "Manager_aarch64.dmg";
  const archive = "Manager_aarch64.app.tar.gz";
  const repos = {
    uploadReleaseAsset: async ({
      name,
      data,
    }: {
      name: string;
      data: Buffer;
    }) => {
      assets.set(name, data);
      return { data: { name: name.endsWith(".tar.gz") ? archive : name } };
    },
  };
  const fs = {
    readdirSync: () => [dmg],
    readFileSync: (file: string) => {
      if (file.endsWith("package.json")) return '{"version":"2.4.0"}';
      return Buffer.from(file.endsWith(".sig") ? signature : "bundle");
    },
  };
  await runInNewContext(
    script("actions/build-macos/action.yml", "Upload to release"),
    {
      Buffer,
      context,
      require: (name: string) => (name === "fs" ? fs : path),
      process: { env: { RELEASE_ID: "42", RELEASE_TAG: tag } },
      github: { rest: { repos } },
    },
  );
  return assets;
}

for (const tag of ["v2.4.0", "nightly"]) {
  test(`macOS publishes its own updater using the uploaded archive name for ${tag}`, async () => {
    const assets = await upload(tag);
    const manifest = JSON.parse(
      assets.get("latest-macos.json")?.toString() ?? "{}",
    );
    const entry = {
      signature: "signed",
      url: `https://github.com/example/dmm/releases/download/${tag}/Manager_aarch64.app.tar.gz`,
    };
    expect(manifest.platforms).toEqual({
      "darwin-aarch64": entry,
      "darwin-aarch64-app": entry,
    });
    expect(assets.has("latest.json")).toBe(false);
  });
}

test("test releases only upload the CEF DMG", async () => {
  expect([...(await upload("")).keys()]).toEqual(["Manager_aarch64-cef.dmg"]);
});

test("an empty signature stops macOS publication", async () => {
  await expect(upload("nightly", " ")).rejects.toThrow(/signature/);
});

test("cleanup preserves a draft that was published before cleanup ran", async () => {
  for (const cleanup of [
    script("workflows/release.yml", "  cleanup-release:"),
    script("workflows/nightly.yml", "  cleanup-nightly:"),
  ]) {
    for (const draft of [false, true]) {
      const releases = new Set(["42"]);
      const repos = {
        getRelease: async () => ({ data: { draft } }),
        deleteRelease: async ({ release_id }: { release_id: string }) =>
          releases.delete(String(release_id)),
      };
      await runInNewContext(cleanup, {
        context,
        process: { env: { release_id: "42" } },
        github: { rest: { repos } },
      });
      expect(releases.has("42")).toBe(!draft);
    }
  }
});
