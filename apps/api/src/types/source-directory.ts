import type {
  SourceDirectoryArtifactRef,
  SourceDirectoryState,
} from "@deadlock-mods/database";
import type { BaseJobData } from "@deadlock-mods/queue";
import type { SourceListing } from "@/source-directory/documents";

export interface LoadedCatalog {
  listings: SourceListing[];
  /** Static catalogs only; API catalogs have no snapshot. */
  snapshotId: string | null;
}

export interface CheckSummary {
  previousState: SourceDirectoryState;
  state: SourceDirectoryState;
  ok: boolean;
  error: string | null;
  modCount: number | null;
  artifacts: number;
}

export interface CatalogAggregates {
  modCount: number;
  contentTypes: string[];
  previewImageUrls: string[];
  /** The static snapshot ID, or a digest of an API catalog's listings. */
  snapshotId: string;
  latestListingUpdate: Date | null;
  artifacts: SourceDirectoryArtifactRef[];
}

export interface CheckedSource {
  descriptor: NormalizedDescriptor | NormalizedBuilder;
  aggregates: CatalogAggregates;
}

export interface PublicGetOptions {
  timeoutMs: number;
  maxBytes: number;
}

export interface SourceDirectoryCheckJobData extends BaseJobData {
  entryId: string;
}

export interface SourceOrigins {
  api: string[];
  downloads: string[];
  media: string[];
}

export interface NormalizedBuilder {
  sourceId: string;
  name: string;
  description: string | null;
  iconUrl: string | null;
  homepageUrl: string;
  previewImageUrls: string[];
}

export interface NormalizedDescriptor {
  sourceId: string;
  name: string;
  description: string | null;
  iconUrl: string | null;
  homepageUrl: string | null;
  catalog:
    | { kind: "static"; indexUrl: string }
    | {
        kind: "api";
        listUrl: string;
        detailUrlTemplate: string | null;
      };
  networkOrigins: SourceOrigins;
}
