import { expect, it } from "bun:test";
import { SourceDirectoryListResponseSchema } from "@deadlock-mods/shared";
import { publicDirectory } from "./list";

const fields = {
  origin: "https://example.org",
  descriptorUrl: "https://example.org/source.json",
  sourceId: "source",
  name: "Source",
  description: null,
  iconUrl: null,
  homepageUrl: null,
  modCount: 0,
  contentTypes: [],
  previewImageUrls: [],
  lastCatalogChangeAt: null,
  addCount: 0,
  verifiedAt: null,
};

it("keeps all builders out of catalog results and only publishes reviewed builders", () => {
  const result = publicDirectory([
    { ...fields, id: "catalog", kind: "catalog", reviewState: "unreviewed" },
    { ...fields, id: "hidden", kind: "builder", reviewState: "unreviewed" },
    { ...fields, id: "visible", kind: "builder", reviewState: "approved" },
  ]);
  expect(result.entries.map(({ id }) => id)).toEqual(["catalog"]);
  expect(result.builders.map(({ id }) => id)).toEqual(["visible"]);
  expect(
    SourceDirectoryListResponseSchema.parse({ entries: result.entries })
      .builders,
  ).toEqual([]);
});

it("publishes approved sources as unverified until a moderator verifies them", () => {
  const { entries } = publicDirectory([
    {
      ...fields,
      id: "approved",
      kind: "catalog",
      reviewState: "approved",
    },
    {
      ...fields,
      id: "verified",
      kind: "catalog",
      reviewState: "approved",
      verifiedAt: new Date(),
    },
  ]);
  expect(
    entries.map(({ id, verified, reviewState }) => ({
      id,
      verified,
      reviewState,
    })),
  ).toEqual([
    { id: "approved", verified: false, reviewState: "unreviewed" },
    { id: "verified", verified: true, reviewState: "approved" },
  ]);
});
