import { z } from "zod";

export const policyProviderSchema = z.literal("gamebanana");
export const policySubmissionTypeSchema = z.enum(["mod", "sound"]);
export const policyRuleKindSchema = z.enum([
  "hidden",
  "blacklisted",
  "takedown",
  "metadata_correction",
  "emergency_disable",
  "edit_restricted",
]);
/** The kinds desktop releases before manifest v2 can parse. */
export const policyV1RuleKindSchema = policyRuleKindSchema.exclude([
  "edit_restricted",
]);

/**
 * Request header a client sends to receive manifest v2. Clients that don't
 * send it get v1, which leaves out the kinds and fields they would reject.
 */
export const POLICY_MANIFEST_VERSION_HEADER = "X-DMM-Policy-Version";

export const policyEditRestrictionSchema = z
  .object({
    level: z.enum(["forbidden", "permission"]),
    excerpt: z.string(),
  })
  .strict();

const policyDonationLinkSchema = z
  .object({
    url: z.string(),
    platform: z.string(),
  })
  .strict();

const policyDownloadCorrectionSchema = z
  .object({
    url: z.string(),
    file: z.string(),
  })
  .strict();

/**
 * Category a metadata correction gives a GameBanana upload that is a
 * gameinfo.gi performance config rather than a mod. The desktop app sends
 * these to its Performance page instead of installing them.
 */
export const PERFORMANCE_CONFIG_CATEGORY = "Performance Configs";

export const policyMetadataCorrectionSchema = z
  .object({
    name: z.string().optional(),
    description: z.string().optional(),
    category: z.string().optional(),
    hero: z.string().optional(),
    isMap: z.boolean().optional(),
    isAudio: z.boolean().optional(),
    isNSFW: z.boolean().optional(),
    isObsolete: z.boolean().optional(),
    tags: z.array(z.string()).optional(),
    metadata: z
      .object({
        mapName: z.string().optional(),
        donationLinks: z.array(policyDonationLinkSchema).optional(),
      })
      .strict()
      .optional(),
    downloads: z.array(policyDownloadCorrectionSchema).optional(),
  })
  .strict();

const policyManifestRuleV1Schema = z
  .object({
    provider: policyProviderSchema,
    submissionType: policySubmissionTypeSchema,
    submissionId: z.string().regex(/^[1-9]\d*$/),
    kind: policyV1RuleKindSchema,
    reason: z.string().nullable(),
    correction: policyMetadataCorrectionSchema.nullable(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export const policyManifestRuleSchema = policyManifestRuleV1Schema
  .extend({
    kind: policyRuleKindSchema,
    restriction: policyEditRestrictionSchema.nullable(),
  })
  .strict()
  .refine(
    (rule) => (rule.kind === "edit_restricted") === (rule.restriction !== null),
    { message: "Restriction payload does not match its rule kind" },
  );

export const policyManifestV1Schema = z
  .object({
    version: z.literal(1),
    revision: z.number().int().nonnegative(),
    generatedAt: z.string().datetime(),
    rules: z.array(policyManifestRuleV1Schema),
  })
  .strict();

export const policyManifestV2Schema = policyManifestV1Schema
  .extend({
    version: z.literal(2),
    rules: z.array(policyManifestRuleSchema),
  })
  .strict();

export const policyManifestSchema = z.union([
  policyManifestV1Schema,
  policyManifestV2Schema,
]);

export type PolicyManifest = z.infer<typeof policyManifestSchema>;
export type PolicyManifestV1 = z.infer<typeof policyManifestV1Schema>;
export type PolicyManifestV2 = z.infer<typeof policyManifestV2Schema>;
export type PolicyManifestRule = z.infer<typeof policyManifestRuleSchema>;
export type PolicyEditRestriction = z.infer<typeof policyEditRestrictionSchema>;
export type PolicyMetadataCorrection = z.infer<
  typeof policyMetadataCorrectionSchema
>;
