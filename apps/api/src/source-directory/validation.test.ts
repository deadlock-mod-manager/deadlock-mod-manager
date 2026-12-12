import { describe, expect, it } from "bun:test";
import { ok } from "neverthrow";
import type { z } from "zod";
import {
  builderDescriptorSchema,
  directoryDescriptorSchema,
  descriptorSchema,
  releaseSchema,
} from "./documents";
import {
  clampDescription,
  matchesDirectoryIdentity,
  validateBuilderDescriptor,
  validateDescriptor,
  validateRelease,
} from "./validation";

type DescriptorInput = Partial<z.input<typeof descriptorSchema>>;
type ReleaseInput = z.input<typeof releaseSchema>;
type ArtifactInput = Partial<ReleaseInput["artifacts"][number]>;

const descriptorUrl = new URL("https://mods.example.org/dmm/dmm-source.json");
const origins = {
  api: ["https://mods.example.org"],
  downloads: ["https://cdn.example.org"],
  media: ["https://cdn.example.org"],
};

const descriptor = (overrides: DescriptorInput = {}) =>
  descriptorSchema.parse({
    format: "dmm-source",
    protocolVersion: "1.0",
    sourceId: "community",
    name: "Community Mods",
    gameId: "deadlock",
    catalog: { kind: "static", indexUrl: "./catalog.json" },
    networkOrigins: {
      api: ["https://mods.example.org/"],
      downloads: ["https://cdn.example.org"],
      media: ["https://cdn.example.org"],
    },
    ...overrides,
  });

const builder = {
  schemaVersion: 1,
  protocolVersion: 1,
  id: "example-builder",
  name: "Example Builder",
  homepage: "https://mods.example.org/editor",
  previewImageUrls: ["https://mods.example.org/preview.webp"],
};
const builderUrl = new URL("https://mods.example.org/builder.json");

describe("browser builder directory", () => {
  it("recognizes a builder without a catalog and pins its reviewed identity", () => {
    const doc = directoryDescriptorSchema.parse(builder);
    if ("catalog" in doc) throw new Error("Expected a browser builder");
    const result = validateBuilderDescriptor(doc, builderUrl);
    if (result.isErr()) throw result.error;
    expect(result.value.previewImageUrls).toEqual(builder.previewImageUrls);
    expect(
      matchesDirectoryIdentity(
        { kind: "catalog", sourceId: null },
        result.value,
      ),
    ).toBe(true);
    expect(
      matchesDirectoryIdentity(
        { kind: "builder", sourceId: builder.id },
        result.value,
      ),
    ).toBe(true);
    expect(
      matchesDirectoryIdentity(
        { kind: "catalog", sourceId: builder.id },
        result.value,
      ),
    ).toBe(false);
    expect(
      matchesDirectoryIdentity(
        { kind: "builder", sourceId: "other" },
        result.value,
      ),
    ).toBe(false);
  });

  it.each([
    { protocolVersion: 2 },
    { origins: ["https://other.example.org"] },
    { id: "builder?query" },
    { name: "Builder\u202e" },
    {
      previewImageUrls: Array.from(
        { length: 4 },
        () => builder.previewImageUrls[0],
      ),
    },
  ])("rejects unsupported descriptor fields %j", (overrides) => {
    expect(
      directoryDescriptorSchema.safeParse({ ...builder, ...overrides }).success,
    ).toBe(false);
  });

  it.each([
    { id: "deadlockforge" },
    { homepage: "https://another.example.org/editor" },
    { iconUrl: "https://mods.example.org/logo.svg" },
    { previewImageUrls: ["https://cdn.example.org/item.png"] },
  ])("rejects reserved identities and unsafe links %j", (overrides) => {
    const raw = builderDescriptorSchema.parse({ ...builder, ...overrides });
    expect(validateBuilderDescriptor(raw, builderUrl).isErr()).toBe(true);
  });
});

describe("validateDescriptor", () => {
  it("resolves the catalog and normalizes origins", () => {
    const normalized = validateDescriptor(descriptor(), descriptorUrl);
    expect(
      normalized.map(({ catalog, networkOrigins }) => ({
        catalog,
        networkOrigins,
      })),
    ).toEqual(
      ok({
        catalog: {
          kind: "static",
          indexUrl: "https://mods.example.org/dmm/catalog.json",
        },
        networkOrigins: origins,
      }),
    );
  });

  const invalidDescriptors: Array<[string, DescriptorInput]> = [
    [
      "an origin with a path",
      { networkOrigins: { ...origins, api: ["https://mods.example.org/v1"] } },
    ],
    ["no download origin", { networkOrigins: { ...origins, downloads: [] } }],
    [
      "a catalog off the API origins",
      {
        catalog: {
          kind: "static",
          indexUrl: "https://cdn.example.org/catalog.json",
        },
      },
    ],
    ["a non-raster icon", { iconUrl: "https://cdn.example.org/icon.svg" }],
    ["a description over 2 KiB", { description: "é".repeat(1025) }],
    ["a description with a NUL", { description: "Skins\0HUDs" }],
  ];
  it.each(invalidDescriptors)("rejects %s", (_case, overrides) => {
    expect(
      validateDescriptor(descriptor(overrides), descriptorUrl).isErr(),
    ).toBe(true);
  });
});

describe("clampDescription", () => {
  it("keeps one line of plain text within the limit", () => {
    expect(clampDescription("  Skins\n\tand  HUDs ")).toBe("Skins and HUDs");
    expect(clampDescription("   ")).toBeNull();
    const clamped = clampDescription("x".repeat(1000));
    expect(clamped).toHaveLength(300);
    expect(clamped).toEndWith("…");
  });
});

const release = (
  artifact: ArtifactInput,
  installation: ReleaseInput["installation"] = { mode: "manual" },
) =>
  releaseSchema.parse({
    id: "r1",
    contentRevision: "c1",
    artifacts: [
      {
        id: "a1",
        filename: "mod.zip",
        format: "zip",
        download: { url: "../files/mod.zip" },
        ...artifact,
      },
    ],
    installation,
  });

describe("validateRelease", () => {
  const invalidArtifacts: Array<[string, ArtifactInput]> = [
    ["a download off the download origins", {}],
    [
      "both a URL and a resolver",
      {
        download: {
          url: "https://cdn.example.org/mod.zip",
          resolverUrl: "https://mods.example.org/resolve",
        },
      },
    ],
    [
      "a mismatched extension",
      { download: { url: "https://cdn.example.org/mod.zip" }, format: "vpk" },
    ],
    [
      "a malformed digest",
      {
        download: { url: "https://cdn.example.org/mod.zip" },
        hashes: { sha256: "abc" },
      },
    ],
  ];
  it.each(invalidArtifacts)("rejects %s", (_case, artifact) => {
    expect(
      validateRelease(
        release(artifact),
        new URL("https://mods.example.org/r.json"),
        origins,
      ).isErr(),
    ).toBe(true);
  });

  it("rejects a component outside the required set and every choice group", () => {
    const plan = {
      mode: "components",
      components: [
        {
          id: "base",
          label: "Base",
          files: [{ artifactId: "a1", path: "base.vpk" }],
        },
        {
          id: "extra",
          label: "Extra",
          files: [{ artifactId: "a1", path: "extra.vpk" }],
        },
      ],
      requiredComponents: ["base"],
    };
    const result = validateRelease(
      release({ download: { url: "https://cdn.example.org/mod.zip" } }, plan),
      descriptorUrl,
      origins,
    );
    expect(result.isErr() && result.error.reason).toContain(
      "required set or one choice group",
    );
  });
});
