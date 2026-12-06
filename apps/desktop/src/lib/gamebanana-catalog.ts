import type { ModDto } from "@deadlock-mods/shared";
import { invoke } from "@tauri-apps/api/core";
import type { CatalogAuthor } from "@/types/generated/CatalogAuthor";
import type { CatalogChangelogDto } from "@/types/generated/CatalogChangelogDto";
import type { CatalogCommentsDto } from "@/types/generated/CatalogCommentsDto";
import type { CatalogDownloadsDto } from "@/types/generated/CatalogDownloadsDto";
import type { CatalogFacet } from "@/types/generated/CatalogFacet";
import type { CatalogModDto } from "@/types/generated/CatalogModDto";
import type { CatalogPageDto } from "@/types/generated/CatalogPageDto";
import type { CatalogQuery } from "@/types/generated/CatalogQuery";
import type { CatalogSyncStatusDto } from "@/types/generated/CatalogSyncStatusDto";
import type { CatalogUpdatesDto } from "@/types/generated/CatalogUpdatesDto";
import type { InstalledSubmissionDto } from "@/types/generated/InstalledSubmissionDto";
import type { LicenseDto } from "@/types/generated/LicenseDto";
import type { WithholdNoticeDto } from "@/types/generated/WithholdNoticeDto";
import type { ModDownloadItem } from "@/types/mods";

export type DirectCatalogPage = {
  items: ModDto[];
  total: number;
  page: number;
  pageSize: number;
  stale: boolean;
};

export const queryGameBananaCatalog = async (
  query: CatalogQuery,
): Promise<DirectCatalogPage> => {
  const result = await invoke<CatalogPageDto>("query_gamebanana_catalog", {
    query,
  });
  return {
    items: result.items.map(catalogModToModDto),
    total: result.total,
    page: result.page,
    pageSize: result.pageSize,
    stale: result.stale,
  };
};

/** Largest page the catalog serves; only for bounded result sets. */
const CATALOG_MAX_PAGE_SIZE = 5_000;

/** An unfiltered first page, to spread targeted overrides onto. */
export const CATALOG_QUERY_DEFAULTS: CatalogQuery = {
  search: "",
  categories: [],
  categoryKeys: [],
  heroes: [],
  authorRemoteId: null,
  excludeFilters: false,
  isAudio: null,
  isMap: null,
  hideNsfw: false,
  nsfwOnly: false,
  hideObsolete: false,
  updatedAfter: null,
  updatedBefore: null,
  addedAfter: null,
  addedBefore: null,
  favorites: [],
  includeWips: false,
  submissionType: null,
  sort: "default",
  page: 0,
  pageSize: CATALOG_MAX_PAGE_SIZE,
};

export const getGameBananaCatalogMods = async (
  authorRemoteId: string | null = null,
): Promise<ModDto[]> => {
  const page = await queryGameBananaCatalog({
    ...CATALOG_QUERY_DEFAULTS,
    authorRemoteId,
  });
  return page.items;
};

/** Category/hero pairs for filter menus; only the query's scope applies. */
export const getGameBananaCatalogFacets = (query: CatalogQuery) =>
  invoke<CatalogFacet[]>("get_gamebanana_catalog_facets", { query });

/** Authors whose name matches the query's search, within its browse scope. */
export const searchGameBananaCatalogAuthors = (query: CatalogQuery) =>
  invoke<CatalogAuthor[]>("search_gamebanana_catalog_authors", { query });

export const getGameBananaCatalogMod = async (
  remoteId: string,
): Promise<
  ModDto & {
    withheld: WithholdNoticeDto | null;
    obsolescenceNotice: string | null;
    license: LicenseDto | null;
  }
> => {
  const result = await invoke<CatalogModDto>(
    "get_gamebanana_submission_detail",
    { remoteId },
  );
  return {
    ...catalogModToModDto(result),
    withheld: result.withheld,
    obsolescenceNotice: result.obsolescenceNotice,
    license: result.license,
  };
};

export const getGameBananaCatalogDownloads = async (
  remoteId: string,
): Promise<{ downloads: ModDownloadItem[]; count: number }> => {
  const result = await invoke<CatalogDownloadsDto>(
    "get_gamebanana_submission_files",
    { remoteId },
  );
  return {
    downloads: result.downloads.map((download) =>
      catalogDownloadToModDownload(remoteId, download),
    ),
    count: result.count,
  };
};

export const getGameBananaComments = (remoteId: string, page: number) =>
  invoke<CatalogCommentsDto>("get_gamebanana_submission_comments", {
    remoteId,
    page,
  });

export const getGameBananaChangelog = (remoteId: string, page: number) =>
  invoke<CatalogChangelogDto>("get_gamebanana_submission_changelog", {
    remoteId,
    page,
  });

const startupUpdateCheckJitter = new Promise<void>((resolve) => {
  globalThis.setTimeout(resolve, Math.floor(Math.random() * 10_000));
});

export const checkDirectGameBananaUpdates = async (
  submissions: InstalledSubmissionDto[],
) => {
  await startupUpdateCheckJitter;
  const result = await invoke<CatalogUpdatesDto>(
    "check_gamebanana_catalog_updates",
    { submissions },
  );
  return {
    updates: result.updates.map((update) => ({
      mod: catalogModToModDto(update.mod),
      updatedAt: update.updatedAt,
      downloads: update.downloads.map((download) =>
        catalogDownloadToModDownload(update.mod.remoteId, download),
      ),
    })),
    unknown: result.unknown,
  };
};

export const inspectGameBananaCatalog = () =>
  invoke<CatalogSyncStatusDto>("inspect_gamebanana_catalog_state");

export const clearGameBananaCatalog = () =>
  invoke<void>("clear_gamebanana_catalog");

/** Resolves to `null` until the catalog has finished a full crawl. */
export const resolveLegacySoundIds = (ids: string[]) =>
  invoke<string[] | null>("resolve_legacy_sound_ids", { ids });

export const synchronizeGameBananaCatalog = (forceRefresh = false) =>
  invoke<CatalogSyncStatusDto>("synchronize_gamebanana_catalog", {
    forceRefresh,
    forceReconcile: false,
  });

const catalogModToModDto = (mod: CatalogModDto): ModDto => ({
  id: mod.id,
  remoteId: mod.remoteId,
  name: mod.name,
  description: mod.description,
  remoteUrl: mod.remoteUrl,
  category: mod.category,
  likes: mod.likes,
  author: mod.author,
  modAuthorId: mod.authorRemoteId ? `gamebanana:${mod.authorRemoteId}` : null,
  downloadable: mod.downloadable,
  remoteAddedAt: secondsToDate(mod.remoteAddedAt),
  remoteUpdatedAt: secondsToDate(mod.remoteUpdatedAt),
  tags: mod.tags,
  images: mod.images,
  thumbnailUrl: mod.thumbnailUrl,
  hero: mod.hero,
  isAudio: mod.isAudio,
  isMap: mod.isMap,
  audioUrl: mod.audioUrl,
  downloadCount: mod.downloadCount,
  isNSFW: mod.isNsfw,
  isObsolete: mod.isObsolete,
  isBlacklisted: false,
  blacklistReason: null,
  blacklistedAt: null,
  blacklistedBy: null,
  filesUpdatedAt: secondsToNullableDate(mod.filesUpdatedAt),
  metadata: mod.metadata
    ? {
        mapName: mod.metadata.mapName ?? undefined,
        donationLinks: mod.metadata.donationLinks,
        videos: mod.metadata.videos.map((video) => ({
          provider: video.provider,
          id: video.id,
          hash: video.hash ?? undefined,
        })),
      }
    : null,
  dependencies: mod.dependencies.map((dependency) => ({
    label: dependency.label,
    url: dependency.url,
    remoteId: dependency.remoteId,
    level: dependencyLevel(dependency.level),
    mustBeDisabled: dependency.mustBeDisabled,
  })),
  overrides: null,
  createdAt: secondsToNullableDate(mod.createdAt),
  updatedAt: secondsToNullableDate(mod.updatedAt),
});

const catalogDownloadToModDownload = (
  remoteId: string,
  download: CatalogDownloadsDto["downloads"][number],
): ModDownloadItem => ({
  url: `gamebanana-file://${encodeURIComponent(remoteId)}/${download.fileId}`,
  size: download.size,
  name: download.name,
  description: download.description,
  createdAt: secondsToNullableDate(download.createdAt),
  updatedAt: secondsToNullableDate(download.updatedAt),
  md5Checksum: download.md5Checksum,
  isArchived: download.isArchived,
});

const secondsToDate = (value: number) => new Date(value * 1_000);

const secondsToNullableDate = (value: number | null) =>
  value === null ? null : secondsToDate(value);

const dependencyLevel = (value: string | null) => {
  if (value === "required" || value === "recommended") return value;
  return null;
};
