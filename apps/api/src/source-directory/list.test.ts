import { expect, it } from "bun:test";
import { SourceDirectoryListResponseSchema } from "@deadlock-mods/shared";
import { publicDirectory } from "./list";

it("keeps all builders out of catalog results and only publishes reviewed builders", () => {
  const fields = {
    origin: "https://example.org",
    descriptorUrl: "https://example.org/builder.json",
    sourceId: "builder",
    name: "Builder",
    description: null,
    iconUrl: null,
    homepageUrl: "https://example.org/",
    modCount: 0,
    contentTypes: [],
    previewImageUrls: [],
    lastCatalogChangeAt: null,
    addCount: 0,
  };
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
