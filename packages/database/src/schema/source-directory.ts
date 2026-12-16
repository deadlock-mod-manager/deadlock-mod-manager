import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { generateId, typeId } from "../extensions/typeid";
import { timestamps } from "./shared/timestamps";

export const sourceDirectoryStates = [
  "pending",
  "listed",
  "rejected",
  "unhealthy",
  "hidden",
  "removed",
] as const;
export const sourceDirectoryReviewStates = ["unreviewed", "approved"] as const;
export const sourceDirectoryHiddenReasons = [
  "reports",
  "reupload",
  "moderator",
] as const;
export const sourceDirectorySubmissionChannels = [
  "desktop",
  "ping",
  "discord",
] as const;
export const sourceDirectoryArtifactDownloadKinds = [
  "direct",
  "resolver",
] as const;
export const sourceDirectoryEventKinds = [
  "listed",
  "reports_threshold",
  "reupload_match",
] as const;

export type SourceDirectoryState = (typeof sourceDirectoryStates)[number];
export type SourceDirectoryReviewState =
  (typeof sourceDirectoryReviewStates)[number];
export type SourceDirectoryHiddenReason =
  (typeof sourceDirectoryHiddenReasons)[number];
export type SourceDirectorySubmissionChannel =
  (typeof sourceDirectorySubmissionChannels)[number];
export type SourceDirectoryArtifactDownloadKind =
  (typeof sourceDirectoryArtifactDownloadKinds)[number];
export type SourceDirectoryEventKind =
  (typeof sourceDirectoryEventKinds)[number];

/** Moderators own these states; checks and automatic hides leave them alone. */
export const sourceDirectoryModeratorOwnedStates: readonly SourceDirectoryState[] =
  ["hidden", "removed"];
/** States that keep a source's (origin, sourceId) from being listed again under another URL. */
export const sourceDirectoryIdentityHoldingStates: readonly SourceDirectoryState[] =
  ["listed", "unhealthy", "hidden", "removed"];
/** States the periodic health check revisits. */
export const sourceDirectoryRecheckableStates: readonly SourceDirectoryState[] =
  ["listed", "unhealthy"];

export const sourceDirectoryEntries = pgTable(
  "source_directory_entry",
  {
    id: typeId("id", "source_dir")
      .primaryKey()
      .$defaultFn(() => generateId("source_dir").toString()),
    descriptorUrl: text("descriptor_url").notNull(),
    kind: text("kind", { enum: ["catalog", "builder"] })
      .notNull()
      .default("catalog"),
    origin: text("origin").notNull(),
    sourceId: text("source_id"),
    name: text("name"),
    description: text("description"),
    iconUrl: text("icon_url"),
    homepageUrl: text("homepage_url"),
    state: text("state", { enum: sourceDirectoryStates })
      .notNull()
      .default("pending"),
    reviewState: text("review_state", { enum: sourceDirectoryReviewStates })
      .notNull()
      .default("unreviewed"),
    verifiedAt: timestamp("verified_at"),
    verifiedBy: text("verified_by"),
    hiddenReason: text("hidden_reason", { enum: sourceDirectoryHiddenReasons }),
    removalReason: text("removal_reason"),
    submittedVia: text("submitted_via", {
      enum: sourceDirectorySubmissionChannels,
    }).notNull(),
    modCount: integer("mod_count").notNull().default(0),
    contentTypes: jsonb("content_types")
      .$type<string[]>()
      .notNull()
      .default([]),
    previewImageUrls: jsonb("preview_image_urls")
      .$type<string[]>()
      .notNull()
      .default([]),
    snapshotId: text("snapshot_id"),
    lastCatalogChangeAt: timestamp("last_catalog_change_at"),
    lastCheckedAt: timestamp("last_checked_at"),
    lastSuccessAt: timestamp("last_success_at"),
    failingSince: timestamp("failing_since"),
    lastError: text("last_error"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("source_directory_entry_descriptor_url_uk").on(
      table.descriptorUrl,
    ),
    index("source_directory_entry_identity_idx").on(
      table.origin,
      table.sourceId,
    ),
    index("source_directory_entry_state_idx").on(table.state),
    check(
      "source_directory_entry_hidden_reason_ck",
      sql`${table.hiddenReason} is null or ${table.state} = 'hidden'`,
    ),
  ],
);

export const sourceDirectoryArtifacts = pgTable(
  "source_directory_artifact",
  {
    id: typeId("id", "source_dir_artifact")
      .primaryKey()
      .$defaultFn(() => generateId("source_dir_artifact").toString()),
    entryId: text("entry_id")
      .notNull()
      .references(() => sourceDirectoryEntries.id, { onDelete: "cascade" }),
    listingId: text("listing_id").notNull(),
    artifactId: text("artifact_id").notNull(),
    sha256: text("sha256").notNull(),
    url: text("url").notNull(),
    downloadKind: text("download_kind", {
      enum: sourceDirectoryArtifactDownloadKinds,
    }).notNull(),
    filename: text("filename").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }),
    // Scans that never reported back because Lockdex died mid-check, or that ran out of time
    interruptedChecks: integer("interrupted_checks").notNull().default(0),
    checkedAt: timestamp("checked_at"),
    checkError: text("check_error"),
    matchedSubmissionType: text("matched_submission_type"),
    matchedSubmissionId: text("matched_submission_id"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("source_directory_artifact_entry_sha256_uk").on(
      table.entryId,
      table.sha256,
    ),
    index("source_directory_artifact_unchecked_idx")
      .on(table.updatedAt)
      .where(sql`${table.checkedAt} is null`),
  ],
);

export const sourceDirectorySuggestions = pgTable(
  "source_directory_suggestion",
  {
    id: typeId("id", "source_dir_suggestion")
      .primaryKey()
      .$defaultFn(() => generateId("source_dir_suggestion").toString()),
    entryId: text("entry_id")
      .notNull()
      .references(() => sourceDirectoryEntries.id, { onDelete: "cascade" }),
    installId: text("install_id").notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("source_directory_suggestion_entry_install_uk").on(
      table.entryId,
      table.installId,
    ),
  ],
);

export const sourceDirectoryReports = pgTable(
  "source_directory_report",
  {
    id: typeId("id", "source_dir_report")
      .primaryKey()
      .$defaultFn(() => generateId("source_dir_report").toString()),
    entryId: text("entry_id")
      .notNull()
      .references(() => sourceDirectoryEntries.id, { onDelete: "cascade" }),
    installId: text("install_id").notNull(),
    reason: text("reason"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("source_directory_report_entry_install_uk").on(
      table.entryId,
      table.installId,
    ),
  ],
);

export const sourceDirectoryBlocks = pgTable(
  "source_directory_block",
  {
    id: typeId("id", "source_dir_block")
      .primaryKey()
      .$defaultFn(() => generateId("source_dir_block").toString()),
    origin: text("origin").notNull(),
    sourceId: text("source_id").notNull(),
    reason: text("reason"),
    createdBy: text("created_by"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("source_directory_block_identity_uk").on(
      table.origin,
      table.sourceId,
    ),
  ],
);

export const sourceDirectoryEvents = pgTable(
  "source_directory_event",
  {
    id: typeId("id", "source_dir_event")
      .primaryKey()
      .$defaultFn(() => generateId("source_dir_event").toString()),
    entryId: text("entry_id")
      .notNull()
      .references(() => sourceDirectoryEntries.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: sourceDirectoryEventKinds }).notNull(),
    detail: text("detail"),
    discordMessageId: text("discord_message_id"),
    ...timestamps,
  },
  (table) => [
    index("source_directory_event_unannounced_idx").on(
      table.discordMessageId,
      table.createdAt,
    ),
    uniqueIndex("source_directory_event_listed_uk")
      .on(table.entryId)
      .where(sql`${table.kind} = 'listed'`),
  ],
);

export type SourceDirectoryEntry = typeof sourceDirectoryEntries.$inferSelect;
export type NewSourceDirectoryEntry =
  typeof sourceDirectoryEntries.$inferInsert;
export type SourceDirectoryArtifact =
  typeof sourceDirectoryArtifacts.$inferSelect;
export type SourceDirectoryEvent = typeof sourceDirectoryEvents.$inferSelect;
export type SourceDirectoryBlock = typeof sourceDirectoryBlocks.$inferSelect;
