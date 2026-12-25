import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

type Manifest = {
  name: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

const root = resolve(import.meta.dir, "../..");
const workflow = readFileSync(
  join(root, ".github/workflows/deploy-services.yml"),
  "utf8",
).replaceAll("\r\n", "\n");

const manifests = new Map<string, { directory: string; manifest: Manifest }>();
for (const path of new Bun.Glob("{apps,packages}/*/package.json").scanSync(
  root,
)) {
  const manifest: Manifest = JSON.parse(readFileSync(join(root, path), "utf8"));
  const directory = path.replaceAll("\\", "/").replace("/package.json", "");
  manifests.set(manifest.name, { directory, manifest });
}

function packagesOf(service: string) {
  const found = new Set<string>();
  const visit = (name: string) => {
    const entry = manifests.get(name);
    if (!entry || found.has(entry.directory)) return;
    found.add(entry.directory);
    const { dependencies, devDependencies } = entry.manifest;
    // Bundled packages are dev dependencies of the service that builds them.
    const names = Object.keys(dependencies ?? {});
    if (entry.directory.startsWith("apps/")) {
      names.push(...Object.keys(devDependencies ?? {}));
    }
    for (const dependency of names) {
      // The website imports only types from the API, erased at build time.
      if (dependency !== "@deadlock-mods/api") visit(dependency);
    }
  };
  visit(`@deadlock-mods/${service}`);
  return [...found].filter((path) => path.startsWith("packages/")).sort();
}

// Listed by file because sources.json must not deploy the API.
const catalogEntries = [
  "packages/perf-catalog/package.json",
  "packages/perf-catalog/tsconfig.json",
  "packages/perf-catalog/*/**",
];

test.each(["api", "auth", "bot", "lockdex", "www"])(
  "%s deploys for exactly the packages it depends on",
  (service) => {
    const filter = workflow
      .split(`\n            ${service}:\n`)[1]
      ?.split(/\n {12}\w+:\n|\n\n/)[0];
    const listed: string[] =
      filter?.match(/(?<=^ +- ')packages\/[^']+/gm) ?? [];
    const expected = packagesOf(service).flatMap((path) =>
      path === "packages/perf-catalog" ? catalogEntries : [`${path}/**`],
    );
    expect(listed.sort()).toEqual(expected.sort());
  },
);
