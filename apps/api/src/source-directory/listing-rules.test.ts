import { describe, expect, it } from "bun:test";
import type { z } from "zod";
import {
  listingSchema,
  type releaseSchema,
  type SourceListing,
} from "./documents";
import {
  SOURCE_DIRECTORY_MAX_ARTIFACT_BYTES,
  SOURCE_DIRECTORY_MAX_ARTIFACTS,
} from "./constants";
import { aggregateCatalog, findListingRuleViolations } from "./listing-rules";

type ListingInput = Partial<z.input<typeof listingSchema>>;
type ArtifactInput = Partial<
  z.input<typeof releaseSchema>["artifacts"][number]
>;

const SHA = "0ef66746810e2611130e9407a078daeb9657f3716fe5f952bc555276b2af7c5a";

const listing = (id: string, overrides: ListingInput = {}): SourceListing =>
  listingSchema.parse({
    id,
    title: `Mod ${id}`,
    availability: "available",
    isNsfw: false,
    release: {
      id: "r1",
      contentRevision: "c1",
      artifacts: [
        {
          id: "a1",
          filename: "mod.vpk",
          format: "vpk",
          download: { url: `https://cdn.example.org/${id}.vpk` },
          size: 141,
          hashes: { sha256: SHA },
        },
      ],
      installation: { mode: "manual" },
    },
    ...overrides,
  });

const withArtifact = (artifact: ArtifactInput): ListingInput => ({
  release: {
    id: "r1",
    contentRevision: "c1",
    artifacts: [
      {
        id: "a1",
        filename: "mod.zip",
        format: "zip",
        download: { url: "https://cdn.example.org/mod.zip" },
        ...artifact,
      },
    ],
    installation: { mode: "manual" },
  },
});

describe("findListingRuleViolations", () => {
  const violations: Array<[string, ListingInput, string]> = [
    ["missing isNsfw", { isNsfw: null }, "must set isNsfw"],
    ["a display-name hero", { hero: "Abrams" }, 'hero "Abrams"'],
    ["a custom category", { contentType: "Skins" }, 'content type "Skins"'],
    ["no size", withArtifact({ hashes: { sha256: SHA } }), "SHA-256"],
    [
      "md5 only",
      withArtifact({ size: 1, hashes: { md5: "a".repeat(32) } }),
      "SHA-256",
    ],
  ];
  it.each(violations)("flags %s", (_case, overrides, message) => {
    const [violation] = findListingRuleViolations([listing("a", overrides)]);
    expect(violation).toContain(message);
  });

  it("exempts removed listings", () => {
    expect(
      findListingRuleViolations([
        listingSchema.parse({ id: "gone", availability: "removed" }),
      ]),
    ).toEqual([]);
  });

  it("flags a source with more distinct files than the directory checks", () => {
    const catalog = Array.from(
      { length: SOURCE_DIRECTORY_MAX_ARTIFACTS + 1 },
      (_, index) =>
        listing(
          `mod-${index}`,
          withArtifact({
            size: 1,
            hashes: { sha256: index.toString(16).padStart(64, "0") },
          }),
        ),
    );
    expect(findListingRuleViolations(catalog)[0]).toContain("distinct files");
    expect(findListingRuleViolations(catalog.slice(1))).toEqual([]);
  });

  it("flags a source whose declared file sizes exceed the download budget", () => {
    const half = SOURCE_DIRECTORY_MAX_ARTIFACT_BYTES / 2;
    const sized = (id: string, size: number) =>
      listing(
        id,
        withArtifact({ size, hashes: { sha256: id.padStart(64, "0") } }),
      );
    expect(
      findListingRuleViolations([sized("a", half), sized("b", half + 1)])[0],
    ).toContain("GiB");
    expect(
      findListingRuleViolations([sized("a", half), sized("b", half)]),
    ).toEqual([]);
  });
});

describe("aggregateCatalog", () => {
  it("counts live listings and previews only safe-for-work images", () => {
    const aggregates = aggregateCatalog({
      snapshotId: "snap-1",
      listings: [
        listing("nsfw", {
          isNsfw: true,
          contentType: "models",
          images: ["https://cdn.example.org/nsfw.png"],
        }),
        listing("a", {
          contentType: "skins",
          images: [
            "https://cdn.example.org/a1.png",
            "https://cdn.example.org/a2.png",
          ],
        }),
        listing("b", {
          contentType: "hud",
          images: ["https://cdn.example.org/b.png"],
        }),
        listing("c", { images: ["https://cdn.example.org/c.png"] }),
        listing("d", { images: ["https://cdn.example.org/d.png"] }),
        listingSchema.parse({
          id: "gone",
          availability: "removed",
          contentType: "music",
        }),
      ],
    });
    expect(aggregates.modCount).toBe(5);
    expect(aggregates.contentTypes).toEqual(["skins", "hud", "models"]);
    expect(aggregates.previewImageUrls).toEqual([
      "https://cdn.example.org/a1.png",
      "https://cdn.example.org/b.png",
      "https://cdn.example.org/c.png",
    ]);
  });

  it("keeps one artifact row per digest, matching case-insensitively", () => {
    const { artifacts } = aggregateCatalog({
      snapshotId: null,
      listings: [
        listing("a"),
        listing(
          "b",
          withArtifact({ size: 1, hashes: { sha256: SHA.toUpperCase() } }),
        ),
      ],
    });
    expect(artifacts).toEqual([
      {
        listingId: "a",
        artifactId: "a1",
        sha256: SHA,
        url: "https://cdn.example.org/a.vpk",
        downloadKind: "direct",
        filename: "mod.vpk",
        sizeBytes: 141,
      },
    ]);
  });
});
