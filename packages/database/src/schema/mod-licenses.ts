import {
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { generateId, typeId } from "../extensions/typeid";
import { policyProviders, policySubmissionTypes } from "./policy-rules";
import { timestamps } from "./shared/timestamps";

/** What a license says about editing a mod privately, as the classifier labels it. */
export const licenseVerdicts = [
  "allowed",
  "forbidden",
  "partially_forbidden",
  "ask_first",
  "sharing_only",
  "not_addressed",
] as const;

export type LicenseVerdict = (typeof licenseVerdicts)[number];

/** GameBanana's permission checklist; every item is about sharing, not private edits. */
export interface LicenseChecklist {
  yes: string[];
  ask: string[];
  onlyIfSame: string[];
  no: string[];
}

export interface LicenseClassification {
  probabilities: Record<string, number>;
  blanketEditBan: number;
  appliesToThisMod: number;
}

export const modLicenses = pgTable(
  "mod_license",
  {
    id: typeId("id", "mod_license")
      .primaryKey()
      .$defaultFn(() => generateId("mod_license").toString()),
    provider: text("provider", { enum: policyProviders }).notNull(),
    submissionType: text("submission_type", {
      enum: policySubmissionTypes,
    }).notNull(),
    submissionId: text("submission_id").notNull(),
    /** The author's license as GameBanana HTML. */
    license: text("license").notNull(),
    checklist: jsonb("checklist").$type<LicenseChecklist>().notNull(),
    /** Changes when the license text does; a new hash means classifying again. */
    textHash: text("text_hash").notNull(),
    /** Null until the text is classified. */
    verdict: text("verdict", { enum: licenseVerdicts }),
    confidence: real("confidence"),
    /** Jev's answers; null when code settled the verdict without a model. */
    classification: jsonb("classification").$type<LicenseClassification>(),
    /** The model that classified the text, or `rule` when code settled it. */
    modelVersion: text("model_version"),
    classifiedAt: timestamp("classified_at", { mode: "date" }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("mod_license_identity_idx").on(
      table.provider,
      table.submissionType,
      table.submissionId,
    ),
  ],
);

export type ModLicense = typeof modLicenses.$inferSelect;
export type NewModLicense = typeof modLicenses.$inferInsert;
