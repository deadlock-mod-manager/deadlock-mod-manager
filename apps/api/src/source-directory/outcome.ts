import type {
  SourceDirectoryCheckOutcome,
  SourceDirectoryEntry,
} from "@deadlock-mods/database";
import {
  sourceDirectoryModeratorOwnedStates,
  sourceDirectoryRecheckableStates,
} from "@deadlock-mods/database/schema/source-directory";
import type { Result } from "neverthrow";
import { SOURCE_DIRECTORY_UNHEALTHY_AFTER_MS } from "@/source-directory/constants";
import {
  ListingRuleError,
  type SourceLoadError,
} from "@/source-directory/errors";
import type { CheckedSource } from "@/types/source-directory";

type EntrySnapshot = Pick<
  SourceDirectoryEntry,
  "id" | "state" | "failingSince" | "snapshotId"
>;

const successOutcome = (
  entry: EntrySnapshot,
  { descriptor, aggregates }: CheckedSource,
  now: Date,
): SourceDirectoryCheckOutcome => {
  const catalogChanged = aggregates.snapshotId !== entry.snapshotId;
  const firstSnapshot = entry.snapshotId === null;
  const transition: SourceDirectoryCheckOutcome["transition"] =
    sourceDirectoryModeratorOwnedStates.includes(entry.state)
      ? null
      : { state: "listed", failingSince: null };
  let lastCatalogChangeAt: Date | undefined;
  if (catalogChanged) {
    lastCatalogChangeAt =
      firstSnapshot && aggregates.latestListingUpdate
        ? new Date(
            Math.min(aggregates.latestListingUpdate.getTime(), now.getTime()),
          )
        : now;
  }
  return {
    entryId: entry.id,
    expectedState: entry.state,
    transition,
    data: {
      kind: "catalog" in descriptor ? "catalog" : "builder",
      name: descriptor.name,
      description: descriptor.description,
      iconUrl: descriptor.iconUrl,
      homepageUrl: descriptor.homepageUrl,
      sourceId: descriptor.sourceId,
      modCount: aggregates.modCount,
      contentTypes: aggregates.contentTypes,
      previewImageUrls: aggregates.previewImageUrls,
      snapshotId: aggregates.snapshotId,
      lastCatalogChangeAt,
      lastCheckedAt: now,
      lastSuccessAt: now,
      lastError: null,
    },
    artifacts: aggregates.artifacts,
  };
};

const failureTransition = (
  entry: EntrySnapshot,
  error: SourceLoadError | ListingRuleError,
  now: Date,
): SourceDirectoryCheckOutcome["transition"] => {
  if (entry.state === "pending") {
    return { state: "rejected", failingSince: null };
  }
  if (!sourceDirectoryRecheckableStates.includes(entry.state)) return null;
  if (error instanceof ListingRuleError) {
    return { state: "rejected", failingSince: null };
  }
  const failingSince = entry.failingSince ?? now;
  return {
    state:
      now.getTime() - failingSince.getTime() >=
      SOURCE_DIRECTORY_UNHEALTHY_AFTER_MS
        ? "unhealthy"
        : entry.state,
    failingSince,
  };
};

/**
 * Decides what one check does to an entry. Hidden and removed entries only
 * get their data refreshed; moderators own their state.
 */
export const planCheckOutcome = (
  entry: EntrySnapshot,
  result: Result<CheckedSource, SourceLoadError | ListingRuleError>,
  now: Date,
): SourceDirectoryCheckOutcome =>
  result.match(
    (source) => successOutcome(entry, source, now),
    (error) => ({
      entryId: entry.id,
      expectedState: entry.state,
      transition: failureTransition(entry, error, now),
      data: { lastCheckedAt: now, lastError: error.reason },
      artifacts: null,
    }),
  );
