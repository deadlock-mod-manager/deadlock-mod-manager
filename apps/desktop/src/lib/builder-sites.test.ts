import { expect, it } from "bun:test";
import { hasBuilderGrant, matchesBuilderEntry } from "./builder-sites";
import type { BuilderSite } from "@/types/generated/BuilderSite";

const site: BuilderSite = {
  id: "example",
  name: "Example",
  homepage: "https://build.example.org/editor",
  origins: ["https://build.example.org"],
  descriptorUrl: "https://build.example.org/builder.json",
  description: null,
  iconUrl: null,
  previewImageUrls: [],
};

it("a matching directory review identifies a builder but grants no access", () => {
  const entry = { sourceId: site.id, origin: site.origins[0] };
  expect(matchesBuilderEntry(site, entry)).toBe(true);
  expect(hasBuilderGrant([], site)).toBe(false);
  expect(
    matchesBuilderEntry(site, {
      ...entry,
      origin: "https://other.example.org",
    }),
  ).toBe(false);
  expect(matchesBuilderEntry(site, { ...entry, sourceId: "another" })).toBe(
    false,
  );
});

it("requires a fresh grant if the builder changes its origin or adds one", () => {
  const grants = [{ id: site.id, origins: site.origins }];
  const other = "https://other.example.org";
  expect(hasBuilderGrant(grants, site)).toBe(true);
  expect(hasBuilderGrant(grants, { ...site, origins: [other] })).toBe(false);
  expect(
    hasBuilderGrant(grants, { ...site, origins: [...site.origins, other] }),
  ).toBe(false);
});
