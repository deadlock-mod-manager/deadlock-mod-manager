import {
  CONTENT_TYPES,
  type SourceDirectoryEntryDto,
} from "@deadlock-mods/shared";
import { nativeListingVisible } from "@/lib/mod-sources";
import type { NativeSourceListing } from "@/types/generated/NativeSourceListing";
import type { NativeSourceSummary } from "@/types/generated/NativeSourceSummary";
import type { SourceDirectorySort, TaxonomyContentType } from "./types";

export const sourceHost = (origin: string) =>
  origin.replace(/^[a-z]+:\/\//, "");

type SourceIdentity = Pick<SourceDirectoryEntryDto, "origin" | "sourceId">;

/** Directory and enrollment share the source identity: origin plus declared ID. */
const isSameSource = (entry: SourceIdentity, source: NativeSourceSummary) =>
  source.acceptedOrigin === entry.origin &&
  source.descriptor.sourceId === entry.sourceId;

export const findEnrolledSource = (
  entry: SourceIdentity,
  sources: NativeSourceSummary[] | undefined,
) => sources?.find((source) => isSameSource(entry, source));

const matchesSearch = (search: string, values: (string | null)[]) => {
  const needle = search.trim().toLowerCase();
  return (
    !needle || values.some((value) => value?.toLowerCase().includes(needle))
  );
};

export const unlistedEnrolledSources = (
  sources: NativeSourceSummary[],
  entries: SourceIdentity[],
  { search, contentType }: { search: string; contentType: string | null },
) =>
  contentType
    ? []
    : sources.filter(
        (source) =>
          !source.removed &&
          !entries.some((entry) => isSameSource(entry, source)) &&
          matchesSearch(search, [
            source.descriptor.name,
            source.descriptor.description,
            sourceHost(source.acceptedOrigin),
          ]),
      );

export type SourceCardEntry = Pick<
  SourceDirectoryEntryDto,
  | "name"
  | "origin"
  | "iconUrl"
  | "description"
  | "contentTypes"
  | "previewImageUrls"
  | "modCount"
  | "addCount"
  | "lastCatalogChangeAt"
>;

/** Builds the directory's card fields from a source the player added; its last sync stands in for the catalog change time. */
export const enrolledSourceEntry = (
  source: NativeSourceSummary,
  listings: NativeSourceListing[],
): SourceCardEntry => ({
  name: source.descriptor.name,
  origin: source.acceptedOrigin,
  iconUrl: source.descriptor.iconUrl,
  description: source.descriptor.description,
  contentTypes: listings.flatMap(({ contentType }) => contentType ?? []),
  previewImageUrls: listings.flatMap((listing) =>
    nativeListingVisible(listing, true) ? listing.images.slice(0, 1) : [],
  ),
  modCount: source.listingCount,
  addCount: 0,
  lastCatalogChangeAt: source.lastSync,
});

export const knownContentTypes = (ids: string[]): TaxonomyContentType[] =>
  CONTENT_TYPES.filter(({ id }) => ids.includes(id));

export const presentContentTypes = (
  entries: Pick<SourceDirectoryEntryDto, "contentTypes">[],
) => knownContentTypes(entries.flatMap((entry) => entry.contentTypes));

export const contentTypeLabelKey = (id: string) =>
  `modCategories.${id.replaceAll(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())}`;

export const filterSourceDirectory = (
  entries: SourceDirectoryEntryDto[],
  { search, contentType }: { search: string; contentType: string | null },
) =>
  entries.filter(
    (entry) =>
      (!contentType || entry.contentTypes.includes(contentType)) &&
      matchesSearch(search, [
        entry.name,
        entry.description,
        sourceHost(entry.origin),
      ]),
  );

export const timestamp = (value: string | null) =>
  value ? Date.parse(value) || 0 : 0;

export const sortSourceDirectory = (
  entries: SourceDirectoryEntryDto[],
  sort: SourceDirectorySort,
) =>
  [...entries].sort((a, b) => {
    switch (sort) {
      case "most mods":
        return b.modCount - a.modCount;
      case "most added":
        return b.addCount - a.addCount;
      case "recently updated":
        return (
          timestamp(b.lastCatalogChangeAt) - timestamp(a.lastCatalogChangeAt)
        );
    }
  });

const isPublicHost = (hostname: string) =>
  hostname !== "localhost" &&
  !hostname.endsWith(".localhost") &&
  !hostname.endsWith(".local") &&
  !hostname.startsWith("[") &&
  !/^\d+(\.\d+){3}$/.test(hostname);

/** Local and HTTP sources are never sent to the directory; the API rechecks. */
export const isSuggestibleSource = ({
  descriptorUrl,
  allowLocalNetwork,
}: Pick<NativeSourceSummary, "descriptorUrl" | "allowLocalNetwork">) => {
  if (allowLocalNetwork) return false;
  try {
    const url = new URL(descriptorUrl);
    return url.protocol === "https:" && isPublicHost(url.hostname);
  } catch {
    return false;
  }
};

/** Publisher media URLs render only over HTTPS. */
export const isHttpsUrl = (value: string | null): value is string => {
  if (!value) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
};

/** GameBanana is built in, so it shows for every content type and only search hides it. */
export const matchesGameBanana = (search: string) => {
  const needle = search.trim().toLowerCase();
  return !needle || "gamebanana.com".includes(needle);
};
