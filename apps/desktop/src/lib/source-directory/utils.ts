import {
  CONTENT_TYPES,
  type SourceDirectoryEntryDto,
} from "@deadlock-mods/shared";
import type { NativeSourceSummary } from "@/types/generated/NativeSourceSummary";
import type { SourceDirectorySort, TaxonomyContentType } from "./types";

export const sourceHost = (origin: string) =>
  origin.replace(/^[a-z]+:\/\//, "");

/** Directory and enrollment share the source identity: origin plus declared ID. */
export const findEnrolledSource = (
  entry: Pick<SourceDirectoryEntryDto, "origin" | "sourceId">,
  sources: NativeSourceSummary[] | undefined,
) =>
  sources?.find(
    (source) =>
      source.acceptedOrigin === entry.origin &&
      source.descriptor.sourceId === entry.sourceId,
  );

/** Taxonomy order, limited to the types some entry declares. */
export const presentContentTypes = (
  entries: Pick<SourceDirectoryEntryDto, "contentTypes">[],
): TaxonomyContentType[] => {
  const present = new Set(entries.flatMap((entry) => entry.contentTypes));
  return CONTENT_TYPES.filter(({ id }) => present.has(id));
};

export const knownContentTypes = (ids: string[]): TaxonomyContentType[] =>
  CONTENT_TYPES.filter(({ id }) => ids.includes(id));

export const contentTypeLabelKey = (id: string) =>
  `modCategories.${id.replaceAll(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())}`;

export const filterSourceDirectory = (
  entries: SourceDirectoryEntryDto[],
  { search, contentType }: { search: string; contentType: string | null },
) => {
  const needle = search.trim().toLowerCase();
  return entries.filter(
    (entry) =>
      (!contentType || entry.contentTypes.includes(contentType)) &&
      (!needle ||
        [entry.name, entry.description ?? "", sourceHost(entry.origin)].some(
          (value) => value.toLowerCase().includes(needle),
        )),
  );
};

const timestamp = (value: string | null) =>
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
export const isSuggestibleDescriptor = (descriptorUrl: string) => {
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
