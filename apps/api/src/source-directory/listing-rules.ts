import { createHash } from "node:crypto";
import type { SourceDirectoryArtifactRef } from "@deadlock-mods/database";
import { CONTENT_TYPES, HERO_IDS } from "@deadlock-mods/shared";
import {
  SOURCE_DIRECTORY_MAX_ARTIFACT_BYTES,
  SOURCE_DIRECTORY_MAX_ARTIFACTS,
} from "./constants";
import type { SourceArtifact, SourceListing } from "./documents";
import type {
  LoadedCatalog,
  CatalogAggregates,
} from "@/types/source-directory";

const MAX_REPORTED_VIOLATIONS = 5;
const MAX_PREVIEW_IMAGES = 3;
const GIB = 1024 ** 3;

const heroIds = new Set<string>(Object.values(HERO_IDS));
const contentTypeIds = new Set<string>(CONTENT_TYPES.map(({ id }) => id));

const isListed = (listing: SourceListing) => listing.availability !== "removed";

const listingViolations = (listing: SourceListing): string[] => {
  const label = `Listing "${listing.id}"`;
  const violations: string[] = [];
  if (listing.isNsfw == null) {
    violations.push(`${label} must set isNsfw to true or false`);
  }
  if (listing.hero && !heroIds.has(listing.hero)) {
    violations.push(
      `${label} uses hero "${listing.hero}", which is not a DMM taxonomy ID`,
    );
  }
  if (listing.contentType && !contentTypeIds.has(listing.contentType)) {
    violations.push(
      `${label} uses content type "${listing.contentType}", which is not a DMM taxonomy ID`,
    );
  }
  for (const artifact of listing.release?.artifacts ?? []) {
    if (artifact.size == null || !artifact.hashes?.sha256) {
      violations.push(
        `${label} artifact "${artifact.id}" needs a SHA-256 digest and a size`,
      );
    }
  }
  return violations;
};

const artifactDigest = (artifact: SourceArtifact) =>
  artifact.hashes?.sha256?.toLowerCase();

const artifactBudgetViolations = (listed: SourceListing[]): string[] => {
  const sizes = new Map<string, number>();
  for (const listing of listed) {
    for (const artifact of listing.release?.artifacts ?? []) {
      const digest = artifactDigest(artifact);
      if (digest && !sizes.has(digest)) sizes.set(digest, artifact.size ?? 0);
    }
  }
  const totalBytes = [...sizes.values()].reduce((sum, size) => sum + size, 0);
  const violations: string[] = [];
  if (sizes.size > SOURCE_DIRECTORY_MAX_ARTIFACTS) {
    violations.push(
      `The source has ${sizes.size} distinct files; the directory lists sources with at most ${SOURCE_DIRECTORY_MAX_ARTIFACTS}`,
    );
  }
  if (totalBytes > SOURCE_DIRECTORY_MAX_ARTIFACT_BYTES) {
    violations.push(
      `The source's files total ${(totalBytes / GIB).toFixed(1)} GiB; the directory lists sources with at most ${SOURCE_DIRECTORY_MAX_ARTIFACT_BYTES / GIB} GiB`,
    );
  }
  return violations;
};

/**
 * The directory's listing rules on top of the base protocol, which leaves
 * digests and classification optional. Removed listings are tombstones and
 * exempt. Returns the first few violations, or an empty list.
 */
export const findListingRuleViolations = (
  listings: SourceListing[],
): string[] => {
  const listed = listings.filter(isListed);
  return [
    ...artifactBudgetViolations(listed),
    ...listed.flatMap(listingViolations),
  ].slice(0, MAX_REPORTED_VIOLATIONS);
};

const catalogDigest = (listings: SourceListing[]) =>
  `sha256:${createHash("sha256").update(JSON.stringify(listings)).digest("hex")}`;

/** Aggregates a catalog that passed the listing rules. */
export const aggregateCatalog = (catalog: LoadedCatalog): CatalogAggregates => {
  const listed = catalog.listings.filter(isListed);
  const covered = new Set(listed.map(({ contentType }) => contentType));

  const previewImageUrls = listed
    .filter((listing) => listing.isNsfw === false && listing.images.length > 0)
    .slice(0, MAX_PREVIEW_IMAGES)
    .map(({ images }) => images[0]);

  const updates = listed
    .map(({ updatedAt }) => (updatedAt ? Date.parse(updatedAt) : Number.NaN))
    .filter((time) => !Number.isNaN(time));

  const artifacts = new Map<string, SourceDirectoryArtifactRef>();
  for (const listing of listed) {
    for (const artifact of listing.release?.artifacts ?? []) {
      const sha256 = artifactDigest(artifact);
      const { url, resolverUrl } = artifact.download;
      const downloadUrl = url ?? resolverUrl;
      if (
        !sha256 ||
        !downloadUrl ||
        artifact.size == null ||
        artifacts.has(sha256)
      ) {
        continue;
      }
      artifacts.set(sha256, {
        listingId: listing.id,
        artifactId: artifact.id,
        sha256,
        url: downloadUrl,
        downloadKind: url ? "direct" : "resolver",
        filename: artifact.filename,
        sizeBytes: artifact.size,
      });
    }
  }

  return {
    modCount: listed.length,
    contentTypes: CONTENT_TYPES.map(({ id }) => id).filter((id) =>
      covered.has(id),
    ),
    previewImageUrls,
    snapshotId: catalog.snapshotId ?? catalogDigest(catalog.listings),
    latestListingUpdate:
      updates.length > 0 ? new Date(Math.max(...updates)) : null,
    artifacts: [...artifacts.values()],
  };
};
