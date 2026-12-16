import { RuntimeError, ValidationError } from "@deadlock-mods/common";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  not,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import type { Database } from "../client";
import {
  type NewSourceDirectoryEntry,
  type SourceDirectoryArtifact,
  type SourceDirectoryArtifactDownloadKind,
  type SourceDirectoryBlock,
  type SourceDirectoryEntry,
  type SourceDirectoryEvent,
  type SourceDirectoryState,
  type SourceDirectorySubmissionChannel,
  sourceDirectoryArtifacts,
  sourceDirectoryBlocks,
  sourceDirectoryEntries,
  sourceDirectoryEvents,
  sourceDirectoryIdentityHoldingStates,
  sourceDirectoryModeratorOwnedStates,
  sourceDirectoryRecheckableStates,
  sourceDirectoryReports,
  sourceDirectorySuggestions,
} from "../schema/source-directory";

// Postgres allows 65,535 bind parameters per statement
const ARTIFACT_UPSERT_BATCH = 1_000;

export interface ListedSourceDirectoryEntry extends SourceDirectoryEntry {
  addCount: number;
}

export interface SourceDirectoryArtifactRef {
  listingId: string;
  artifactId: string;
  sha256: string;
  url: string;
  downloadKind: SourceDirectoryArtifactDownloadKind;
  filename: string;
  sizeBytes: number;
}

export type SourceDirectoryCheckData = Partial<
  Pick<
    NewSourceDirectoryEntry,
    | "name"
    | "description"
    | "iconUrl"
    | "kind"
    | "homepageUrl"
    | "sourceId"
    | "modCount"
    | "contentTypes"
    | "previewImageUrls"
    | "snapshotId"
    | "lastCatalogChangeAt"
    | "lastCheckedAt"
    | "lastSuccessAt"
    | "lastError"
  >
>;

export interface SourceDirectoryCheckOutcome {
  entryId: string;
  /** The state the checker read; a transition only applies while it still holds. */
  expectedState: SourceDirectoryState;
  transition: {
    state: SourceDirectoryState;
    failingSince: Date | null;
  } | null;
  data: SourceDirectoryCheckData;
  /** The files the catalog lists now, or null when the catalog could not be loaded. */
  artifacts: SourceDirectoryArtifactRef[] | null;
}

export interface SourceDirectoryReuploadMatch {
  submissionType: string;
  submissionId: string;
}

export interface SourceDirectoryArtifactCheckResult {
  checkError: string | null;
  match: SourceDirectoryReuploadMatch | null;
}

export interface SourceDirectoryReport {
  entryId: string;
  installId: string;
  reason: string | null;
}

export interface SourceDirectoryReportResult {
  status: "accepted" | "duplicate";
  hidden: boolean;
}

export interface SourceDirectoryEventWithEntry {
  event: SourceDirectoryEvent;
  entry: SourceDirectoryEntry;
}

export class SourceDirectoryRepository {
  constructor(private readonly db: Database) {}

  async findById(id: string): Promise<SourceDirectoryEntry | null> {
    const [entry] = await this.db
      .select()
      .from(sourceDirectoryEntries)
      .where(eq(sourceDirectoryEntries.id, id))
      .limit(1);
    return entry ?? null;
  }

  async findByDescriptorUrl(
    descriptorUrl: string,
  ): Promise<SourceDirectoryEntry | null> {
    const [entry] = await this.db
      .select()
      .from(sourceDirectoryEntries)
      .where(eq(sourceDirectoryEntries.descriptorUrl, descriptorUrl))
      .limit(1);
    return entry ?? null;
  }

  /** `descriptorUrl` and `origin` must come from a validated public HTTPS URL. */
  async findOrCreate(values: {
    descriptorUrl: string;
    origin: string;
    submittedVia: SourceDirectorySubmissionChannel;
  }): Promise<{ entry: SourceDirectoryEntry; created: boolean }> {
    const [created] = await this.db
      .insert(sourceDirectoryEntries)
      .values(values)
      .onConflictDoNothing({ target: sourceDirectoryEntries.descriptorUrl })
      .returning();
    if (created) return { entry: created, created: true };

    const existing = await this.findByDescriptorUrl(values.descriptorUrl);
    if (!existing) {
      throw new RuntimeError(
        `Descriptor URL conflicted with a missing entry: ${values.descriptorUrl}`,
      );
    }
    return { entry: existing, created: false };
  }

  /** Returns false when this install already suggested the entry. */
  async addSuggestion(entryId: string, installId: string): Promise<boolean> {
    const inserted = await this.db
      .insert(sourceDirectorySuggestions)
      .values({ entryId, installId })
      .onConflictDoNothing()
      .returning({ id: sourceDirectorySuggestions.id });
    return inserted.length > 0;
  }

  /**
   * Records a report against a listed entry, deduplicated per install, and
   * hides the entry once `hideThreshold` reports exist. Returns null when the
   * entry does not exist or is not listed.
   */
  async recordReport(
    report: SourceDirectoryReport,
    hideThreshold: number,
  ): Promise<SourceDirectoryReportResult | null> {
    return await this.db.transaction(async (tx) => {
      // The row lock serializes reports per entry, so the count is exact and the hide happens once
      const [entry] = await tx
        .select({ id: sourceDirectoryEntries.id })
        .from(sourceDirectoryEntries)
        .where(
          and(
            eq(sourceDirectoryEntries.id, report.entryId),
            eq(sourceDirectoryEntries.state, "listed"),
          ),
        )
        .for("update")
        .limit(1);
      if (!entry) return null;

      const inserted = await tx
        .insert(sourceDirectoryReports)
        .values(report)
        .onConflictDoNothing()
        .returning({ id: sourceDirectoryReports.id });
      if (inserted.length === 0) return { status: "duplicate", hidden: false };

      const [reports] = await tx
        .select({ value: count() })
        .from(sourceDirectoryReports)
        .where(eq(sourceDirectoryReports.entryId, report.entryId));
      if ((reports?.value ?? 0) < hideThreshold) {
        return { status: "accepted", hidden: false };
      }

      await tx
        .update(sourceDirectoryEntries)
        .set({ state: "hidden", hiddenReason: "reports" })
        .where(eq(sourceDirectoryEntries.id, report.entryId));
      await tx
        .insert(sourceDirectoryEvents)
        .values({ entryId: report.entryId, kind: "reports_threshold" });
      return { status: "accepted", hidden: true };
    });
  }

  async listListed(): Promise<ListedSourceDirectoryEntry[]> {
    const addCounts = this.db
      .select({
        entryId: sourceDirectorySuggestions.entryId,
        addCount: count().as("add_count"),
      })
      .from(sourceDirectorySuggestions)
      .groupBy(sourceDirectorySuggestions.entryId)
      .as("add_counts");

    const rows = await this.db
      .select({
        entry: sourceDirectoryEntries,
        addCount: sql`coalesce(${addCounts.addCount}, 0)`.mapWith(Number),
      })
      .from(sourceDirectoryEntries)
      .leftJoin(addCounts, eq(addCounts.entryId, sourceDirectoryEntries.id))
      .where(eq(sourceDirectoryEntries.state, "listed"))
      .orderBy(
        desc(sourceDirectoryEntries.lastCatalogChangeAt),
        asc(sourceDirectoryEntries.id),
      );
    return rows.map(({ entry, addCount }) =>
      Object.assign(entry, { addCount }),
    );
  }

  /** Pending entries first, then re-checkable entries not checked since `recheckBefore`. */
  async findDueForCheck(options: {
    recheckBefore: Date;
    limit: number;
  }): Promise<Array<{ id: string; state: SourceDirectoryState }>> {
    const pending = await this.db
      .select({
        id: sourceDirectoryEntries.id,
        state: sourceDirectoryEntries.state,
      })
      .from(sourceDirectoryEntries)
      .where(eq(sourceDirectoryEntries.state, "pending"))
      .orderBy(asc(sourceDirectoryEntries.createdAt))
      .limit(options.limit);
    const remaining = options.limit - pending.length;
    if (remaining <= 0) return pending;

    const stale = await this.db
      .select({
        id: sourceDirectoryEntries.id,
        state: sourceDirectoryEntries.state,
      })
      .from(sourceDirectoryEntries)
      .where(
        and(
          inArray(
            sourceDirectoryEntries.state,
            sourceDirectoryRecheckableStates,
          ),
          or(
            isNull(sourceDirectoryEntries.lastCheckedAt),
            lt(sourceDirectoryEntries.lastCheckedAt, options.recheckBefore),
          ),
        ),
      )
      .orderBy(sql`${sourceDirectoryEntries.lastCheckedAt} asc nulls first`)
      .limit(remaining);
    return [...pending, ...stale];
  }

  async findBlock(
    origin: string,
    sourceId: string,
  ): Promise<SourceDirectoryBlock | null> {
    const [block] = await this.db
      .select()
      .from(sourceDirectoryBlocks)
      .where(
        and(
          eq(sourceDirectoryBlocks.origin, origin),
          eq(sourceDirectoryBlocks.sourceId, sourceId),
        ),
      )
      .limit(1);
    return block ?? null;
  }

  /** True when another entry in an identity-holding state has this (origin, sourceId). */
  async hasIdentityConflict(
    origin: string,
    sourceId: string,
    excludeEntryId: string,
  ): Promise<boolean> {
    const [conflict] = await this.db
      .select({ id: sourceDirectoryEntries.id })
      .from(sourceDirectoryEntries)
      .where(
        and(
          eq(sourceDirectoryEntries.origin, origin),
          eq(sourceDirectoryEntries.sourceId, sourceId),
          ne(sourceDirectoryEntries.id, excludeEntryId),
          inArray(
            sourceDirectoryEntries.state,
            sourceDirectoryIdentityHoldingStates,
          ),
        ),
      )
      .limit(1);
    return conflict !== undefined;
  }

  /**
   * Stores a check: the entry update, the first "listed"
   * event, and the catalog's artifacts. A transition is dropped when a
   * moderator changed the state while the check ran; the data still refreshes.
   */
  async applyCheckOutcome(outcome: SourceDirectoryCheckOutcome): Promise<{
    state: SourceDirectoryState;
  }> {
    return await this.db.transaction(async (tx) => {
      const byId = eq(sourceDirectoryEntries.id, outcome.entryId);
      let [updated] = outcome.transition
        ? await tx
            .update(sourceDirectoryEntries)
            .set({ ...outcome.data, ...outcome.transition })
            .where(
              and(
                byId,
                eq(sourceDirectoryEntries.state, outcome.expectedState),
              ),
            )
            .returning({ state: sourceDirectoryEntries.state })
        : [];
      if (!updated) {
        [updated] = await tx
          .update(sourceDirectoryEntries)
          .set(outcome.data)
          .where(byId)
          .returning({ state: sourceDirectoryEntries.state });
      }

      if (updated.state === "listed") {
        await tx
          .insert(sourceDirectoryEvents)
          .values({ entryId: outcome.entryId, kind: "listed" })
          .onConflictDoNothing({
            target: sourceDirectoryEvents.entryId,
            where: sql`${sourceDirectoryEvents.kind} = 'listed'`,
          });
      }

      if (outcome.artifacts) {
        const artifactRows = outcome.artifacts.map((artifact) => ({
          entryId: outcome.entryId,
          ...artifact,
        }));
        const downloadChanged = sql`(${sourceDirectoryArtifacts.url}, ${sourceDirectoryArtifacts.downloadKind}, ${sourceDirectoryArtifacts.filename}) is distinct from (excluded.url, excluded.download_kind, excluded.filename)`;
        // A failure may come from the old download or size limit, so the corrected file gets another try
        const failedCheckIsStale = sql`${sourceDirectoryArtifacts.checkError} is not null and (${downloadChanged} or ${sourceDirectoryArtifacts.sizeBytes} is distinct from excluded.size_bytes)`;
        // Files the catalog dropped are forgotten, except GameBanana matches, which moderators still need
        await tx.delete(sourceDirectoryArtifacts).where(
          and(
            eq(sourceDirectoryArtifacts.entryId, outcome.entryId),
            isNull(sourceDirectoryArtifacts.matchedSubmissionId),
            artifactRows.length > 0
              ? notInArray(
                  sourceDirectoryArtifacts.sha256,
                  artifactRows.map(({ sha256 }) => sha256),
                )
              : undefined,
          ),
        );
        for (
          let start = 0;
          start < artifactRows.length;
          start += ARTIFACT_UPSERT_BATCH
        ) {
          await tx
            .insert(sourceDirectoryArtifacts)
            .values(artifactRows.slice(start, start + ARTIFACT_UPSERT_BATCH))
            .onConflictDoUpdate({
              target: [
                sourceDirectoryArtifacts.entryId,
                sourceDirectoryArtifacts.sha256,
              ],
              set: {
                listingId: sql`excluded.listing_id`,
                artifactId: sql`excluded.artifact_id`,
                url: sql`excluded.url`,
                downloadKind: sql`excluded.download_kind`,
                filename: sql`excluded.filename`,
                sizeBytes: sql`excluded.size_bytes`,
                interruptedChecks: sql`case when ${downloadChanged} then 0 else ${sourceDirectoryArtifacts.interruptedChecks} end`,
                checkedAt: sql`case when ${failedCheckIsStale} then null else ${sourceDirectoryArtifacts.checkedAt} end`,
                checkError: sql`case when ${failedCheckIsStale} then null else ${sourceDirectoryArtifacts.checkError} end`,
              },
              setWhere: sql`(${sourceDirectoryArtifacts.listingId}, ${sourceDirectoryArtifacts.artifactId}, ${sourceDirectoryArtifacts.url}, ${sourceDirectoryArtifacts.downloadKind}, ${sourceDirectoryArtifacts.filename}, ${sourceDirectoryArtifacts.sizeBytes}) is distinct from (excluded.listing_id, excluded.artifact_id, excluded.url, excluded.download_kind, excluded.filename, excluded.size_bytes)`,
            });
        }
      }

      return updated;
    });
  }

  async findArtifactById(id: string): Promise<SourceDirectoryArtifact | null> {
    const [artifact] = await this.db
      .select()
      .from(sourceDirectoryArtifacts)
      .where(eq(sourceDirectoryArtifacts.id, id))
      .limit(1);
    return artifact ?? null;
  }

  /**
   * Counts a check as interrupted until it reports back or is released. Stamps
   * `updatedAt`, which `retireInterruptedArtifacts` reads as the scan's start.
   */
  async beginArtifactCheck(artifactId: string): Promise<void> {
    await this.db
      .update(sourceDirectoryArtifacts)
      .set({
        interruptedChecks: sql`${sourceDirectoryArtifacts.interruptedChecks} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(sourceDirectoryArtifacts.id, artifactId));
  }

  /** For a check that failed in a way worth retrying, so it does not count as interrupted. */
  async releaseArtifactCheck(artifactId: string): Promise<void> {
    await this.db
      .update(sourceDirectoryArtifacts)
      .set({
        interruptedChecks: sql`greatest(${sourceDirectoryArtifacts.interruptedChecks} - 1, 0)`,
      })
      .where(eq(sourceDirectoryArtifacts.id, artifactId));
  }

  /** Sends an artifact whose check failed for now to the back of the unchecked queue. */
  async deferArtifactCheck(artifactId: string): Promise<void> {
    await this.db
      .update(sourceDirectoryArtifacts)
      .set({ updatedAt: new Date() })
      .where(eq(sourceDirectoryArtifacts.id, artifactId));
  }

  /**
   * Gives up on artifacts whose check keeps taking Lockdex down or running out
   * of time, so they stop being queued. An artifact touched within `graceMs`
   * may have a scan still running that can release its count, so it is left
   * alone; `graceMs` must exceed the longest live scan. Returns how many were
   * retired.
   */
  async retireInterruptedArtifacts(
    threshold: number,
    graceMs: number,
  ): Promise<number> {
    const retired = await this.db
      .update(sourceDirectoryArtifacts)
      .set({
        checkedAt: new Date(),
        checkError: `Lockdex could not finish checking this file in ${threshold} attempts`,
      })
      .where(
        and(
          isNull(sourceDirectoryArtifacts.checkedAt),
          gte(sourceDirectoryArtifacts.interruptedChecks, threshold),
          lt(
            sourceDirectoryArtifacts.updatedAt,
            new Date(Date.now() - graceMs),
          ),
        ),
      )
      .returning({ id: sourceDirectoryArtifacts.id });
    return retired.length;
  }

  /** Artifacts never checked, least recently tried first, skipping removed entries. */
  async findUncheckedArtifacts(
    limit: number,
  ): Promise<SourceDirectoryArtifact[]> {
    const rows = await this.db
      .select({ artifact: sourceDirectoryArtifacts })
      .from(sourceDirectoryArtifacts)
      .innerJoin(
        sourceDirectoryEntries,
        eq(sourceDirectoryEntries.id, sourceDirectoryArtifacts.entryId),
      )
      .where(
        and(
          isNull(sourceDirectoryArtifacts.checkedAt),
          ne(sourceDirectoryEntries.state, "removed"),
        ),
      )
      .orderBy(asc(sourceDirectoryArtifacts.updatedAt))
      .limit(limit);
    return rows.map(({ artifact }) => artifact);
  }

  /**
   * Records an artifact's check, unless the API changed the download the check
   * read since; the row then stays unchecked. A GameBanana match also hides the entry and records a
   * `reupload_match` event, unless a moderator already owns its state.
   */
  async recordArtifactCheck(
    artifact: Pick<
      SourceDirectoryArtifact,
      "id" | "entryId" | "url" | "downloadKind" | "filename" | "sizeBytes"
    >,
    result: SourceDirectoryArtifactCheckResult,
  ): Promise<{ recorded: boolean; hidden: boolean }> {
    return await this.db.transaction(async (tx) => {
      // applyCheckOutcome locks the entry before its artifacts; taking the same order avoids a deadlock
      await tx
        .select({ id: sourceDirectoryEntries.id })
        .from(sourceDirectoryEntries)
        .where(eq(sourceDirectoryEntries.id, artifact.entryId))
        .for("update");
      const recorded = await tx
        .update(sourceDirectoryArtifacts)
        .set({
          checkedAt: new Date(),
          checkError: result.checkError,
          matchedSubmissionType: result.match?.submissionType ?? null,
          matchedSubmissionId: result.match?.submissionId ?? null,
        })
        .where(
          and(
            eq(sourceDirectoryArtifacts.id, artifact.id),
            eq(sourceDirectoryArtifacts.url, artifact.url),
            eq(sourceDirectoryArtifacts.downloadKind, artifact.downloadKind),
            eq(sourceDirectoryArtifacts.filename, artifact.filename),
            artifact.sizeBytes === null
              ? isNull(sourceDirectoryArtifacts.sizeBytes)
              : eq(sourceDirectoryArtifacts.sizeBytes, artifact.sizeBytes),
          ),
        )
        .returning({ id: sourceDirectoryArtifacts.id });
      if (recorded.length === 0) return { recorded: false, hidden: false };
      if (!result.match) return { recorded: true, hidden: false };

      const hidden = await tx
        .update(sourceDirectoryEntries)
        .set({ state: "hidden", hiddenReason: "reupload" })
        .where(
          and(
            eq(sourceDirectoryEntries.id, artifact.entryId),
            not(
              inArray(
                sourceDirectoryEntries.state,
                sourceDirectoryModeratorOwnedStates,
              ),
            ),
          ),
        )
        .returning({ id: sourceDirectoryEntries.id });
      if (hidden.length === 0) return { recorded: true, hidden: false };
      await tx
        .insert(sourceDirectoryEvents)
        .values({ entryId: artifact.entryId, kind: "reupload_match" });
      return { recorded: true, hidden: true };
    });
  }

  async listUnannouncedEvents(
    limit: number,
  ): Promise<SourceDirectoryEventWithEntry[]> {
    return this.db
      .select({
        event: sourceDirectoryEvents,
        entry: sourceDirectoryEntries,
      })
      .from(sourceDirectoryEvents)
      .innerJoin(
        sourceDirectoryEntries,
        eq(sourceDirectoryEvents.entryId, sourceDirectoryEntries.id),
      )
      .where(isNull(sourceDirectoryEvents.discordMessageId))
      .orderBy(asc(sourceDirectoryEvents.createdAt))
      .limit(limit);
  }

  async findReuploadMatches(
    entryId: string,
  ): Promise<SourceDirectoryReuploadMatch[]> {
    const rows = await this.db
      .selectDistinct({
        submissionType: sourceDirectoryArtifacts.matchedSubmissionType,
        submissionId: sourceDirectoryArtifacts.matchedSubmissionId,
      })
      .from(sourceDirectoryArtifacts)
      .where(
        and(
          eq(sourceDirectoryArtifacts.entryId, entryId),
          isNotNull(sourceDirectoryArtifacts.matchedSubmissionId),
        ),
      );
    return rows.flatMap(({ submissionType, submissionId }) =>
      submissionType && submissionId ? [{ submissionType, submissionId }] : [],
    );
  }

  async markEventAnnounced(
    eventId: string,
    discordMessageId: string,
  ): Promise<void> {
    await this.db
      .update(sourceDirectoryEvents)
      .set({ discordMessageId })
      .where(
        and(
          eq(sourceDirectoryEvents.id, eventId),
          isNull(sourceDirectoryEvents.discordMessageId),
        ),
      );
  }

  /**
   * Approves the entry and restores it to listed when it was hidden. Clears its
   * reports so the threshold counts only reports made after the approval.
   */
  async approve(entryId: string): Promise<SourceDirectoryEntry | null> {
    const wasHidden = eq(sourceDirectoryEntries.state, "hidden");
    return this.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(sourceDirectoryEntries)
        .set({
          reviewState: "approved",
          state: sql`case when ${wasHidden} then 'listed' else ${sourceDirectoryEntries.state} end`,
          hiddenReason: sql`case when ${wasHidden} then null else ${sourceDirectoryEntries.hiddenReason} end`,
        })
        .where(
          and(
            eq(sourceDirectoryEntries.id, entryId),
            isNotNull(sourceDirectoryEntries.sourceId),
          ),
        )
        .returning();
      if (!updated) return null;
      await tx
        .delete(sourceDirectoryReports)
        .where(eq(sourceDirectoryReports.entryId, entryId));
      return updated;
    });
  }

  /** Returns null when the entry does not exist or was already removed. */
  async setVerified(
    entryId: string,
    verifiedBy: string | null,
  ): Promise<SourceDirectoryEntry | null> {
    const [updated] = await this.db
      .update(sourceDirectoryEntries)
      .set({ verifiedBy, verifiedAt: verifiedBy ? new Date() : null })
      .where(
        and(
          eq(sourceDirectoryEntries.id, entryId),
          ne(sourceDirectoryEntries.state, "removed"),
        ),
      )
      .returning();
    return updated ?? null;
  }

  /** Returns null when the entry does not exist or was already removed. */
  async hide(entryId: string): Promise<SourceDirectoryEntry | null> {
    const [updated] = await this.db
      .update(sourceDirectoryEntries)
      .set({ state: "hidden", hiddenReason: "moderator" })
      .where(
        and(
          eq(sourceDirectoryEntries.id, entryId),
          ne(sourceDirectoryEntries.state, "removed"),
        ),
      )
      .returning();
    return updated ?? null;
  }

  async remove(
    entryId: string,
    reason: string,
  ): Promise<SourceDirectoryEntry | null> {
    return await this.markRemoved(this.db, entryId, reason);
  }

  /**
   * Removes the entry and blocks its `(origin, sourceId)` from being listed
   * again. Throws a ValidationError when the source ID is not known yet.
   */
  async removeAndBlock(
    entryId: string,
    reason: string,
    createdBy: string,
  ): Promise<SourceDirectoryEntry | null> {
    return this.db.transaction(async (tx) => {
      const updated = await this.markRemoved(tx, entryId, reason);
      if (!updated) {
        return null;
      }
      if (!updated.sourceId) {
        throw new ValidationError(
          "This source has no source ID yet, so it cannot be blocked",
        );
      }
      await tx
        .insert(sourceDirectoryBlocks)
        .values({
          origin: updated.origin,
          sourceId: updated.sourceId,
          reason,
          createdBy,
        })
        .onConflictDoUpdate({
          target: [
            sourceDirectoryBlocks.origin,
            sourceDirectoryBlocks.sourceId,
          ],
          set: { reason, createdBy },
        });
      return updated;
    });
  }

  /**
   * Lifts the block and returns the identity's removed entries to pending, so
   * the checker validates them before they are listed again. An entry with a
   * GameBanana match goes back to hidden with a new `reupload_match` event
   * instead, because the checker does not re-check matched files and a
   * moderator must approve it. Returns null when no block existed for the
   * identity.
   */
  async unblock(
    origin: string,
    sourceId: string,
  ): Promise<{ pending: number; hidden: number } | null> {
    return this.db.transaction(async (tx) => {
      // removeAndBlock locks the entry before the block; taking the same order avoids a deadlock
      const removed = await tx
        .select({ id: sourceDirectoryEntries.id })
        .from(sourceDirectoryEntries)
        .where(
          and(
            eq(sourceDirectoryEntries.origin, origin),
            eq(sourceDirectoryEntries.sourceId, sourceId),
            eq(sourceDirectoryEntries.state, "removed"),
          ),
        )
        .orderBy(asc(sourceDirectoryEntries.id))
        .for("update");
      const deleted = await tx
        .delete(sourceDirectoryBlocks)
        .where(
          and(
            eq(sourceDirectoryBlocks.origin, origin),
            eq(sourceDirectoryBlocks.sourceId, sourceId),
          ),
        )
        .returning({ id: sourceDirectoryBlocks.id });
      if (deleted.length === 0) return null;
      if (removed.length === 0) return { pending: 0, hidden: 0 };

      const removedIds = inArray(
        sourceDirectoryEntries.id,
        removed.map(({ id }) => id),
      );
      const matchedEntryIds = tx
        .select({ entryId: sourceDirectoryArtifacts.entryId })
        .from(sourceDirectoryArtifacts)
        .where(isNotNull(sourceDirectoryArtifacts.matchedSubmissionId));
      const hidden = await tx
        .update(sourceDirectoryEntries)
        .set({ state: "hidden", hiddenReason: "reupload", removalReason: null })
        .where(
          and(removedIds, inArray(sourceDirectoryEntries.id, matchedEntryIds)),
        )
        .returning({ id: sourceDirectoryEntries.id });
      if (hidden.length > 0) {
        await tx.insert(sourceDirectoryEvents).values(
          hidden.map(
            ({ id }): Pick<SourceDirectoryEvent, "entryId" | "kind"> => ({
              entryId: id,
              kind: "reupload_match",
            }),
          ),
        );
      }
      const pending = await tx
        .update(sourceDirectoryEntries)
        .set({ state: "pending", removalReason: null })
        .where(and(removedIds, eq(sourceDirectoryEntries.state, "removed")))
        .returning({ id: sourceDirectoryEntries.id });
      return { pending: pending.length, hidden: hidden.length };
    });
  }

  private async markRemoved(
    db: Pick<Database, "update">,
    entryId: string,
    reason: string,
  ): Promise<SourceDirectoryEntry | null> {
    const [updated] = await db
      .update(sourceDirectoryEntries)
      .set({ state: "removed", removalReason: reason, hiddenReason: null })
      .where(eq(sourceDirectoryEntries.id, entryId))
      .returning();
    return updated ?? null;
  }
}
