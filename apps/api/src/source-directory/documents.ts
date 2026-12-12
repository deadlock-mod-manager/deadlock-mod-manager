import { z } from "zod";

/*
 * Wire shapes of `dmm-source` 1.0 documents as the desktop deserializes them
 * (`native_sources/types.rs`): optional fields accept null, list fields with a
 * serde default only accept a missing value, and unknown fields are ignored
 * except where the desktop denies them.
 */

const optionalText = z.string().nullish();

export const descriptorSchema = z.object({
  format: z.string(),
  protocolVersion: z.string(),
  sourceId: z.string(),
  name: z.string(),
  gameId: z.string(),
  description: optionalText,
  iconUrl: optionalText,
  homepageUrl: optionalText,
  catalog: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("static"), indexUrl: z.string() }),
    z.object({
      kind: z.literal("api"),
      listUrl: z.string(),
      detailUrlTemplate: optionalText,
      releaseUrlTemplate: optionalText,
      releaseHistoryUrlTemplate: optionalText,
    }),
  ]),
  networkOrigins: z.object({
    api: z.array(z.string()),
    downloads: z.array(z.string()),
    media: z.array(z.string()).optional().default([]),
  }),
  capabilities: z
    .object({
      search: optionalText,
      releaseHistory: z.boolean().optional(),
      installationChoices: z.boolean().optional(),
      dependencies: z.boolean().optional(),
      comments: z.boolean().optional(),
      changelog: z.boolean().optional(),
    })
    .nullish(),
});

const builderText = (limit: number) =>
  z
    .string()
    .refine(
      (value) =>
        value.trim().length > 0 &&
        [...value].length <= limit &&
        !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(value),
      "Expected non-empty builder text without control characters",
    );

export const builderDescriptorSchema = z.strictObject({
  schemaVersion: z.literal(1),
  protocolVersion: z.literal(1),
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
  name: builderText(80),
  homepage: z.string().url().max(2048),
  description: builderText(300).nullish(),
  iconUrl: z.string().url().max(2048).nullish(),
  previewImageUrls: z.array(z.string().url().max(2048)).max(3).default([]),
});

export const directoryDescriptorSchema = z.union([
  descriptorSchema,
  builderDescriptorSchema,
]);
export type RawBuilderDescriptor = z.output<typeof builderDescriptorSchema>;

const artifactSchema = z.object({
  id: z.string(),
  filename: z.string(),
  format: z.string(),
  download: z.object({ url: optionalText, resolverUrl: optionalText }),
  size: z.number().int().nonnegative().nullish(),
  hashes: z.strictObject({ sha256: optionalText, md5: optionalText }).nullish(),
});

const installationSchema = z.strictObject({
  mode: z.string(),
  components: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        files: z.array(z.object({ artifactId: z.string(), path: z.string() })),
      }),
    )
    .optional()
    .default([]),
  requiredComponents: z.array(z.string()).optional().default([]),
  choiceGroups: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        minSelections: z.number().int().nonnegative(),
        maxSelections: z.number().int().nonnegative(),
        componentIds: z.array(z.string()),
        defaultComponentIds: z.array(z.string()),
      }),
    )
    .optional()
    .default([]),
});

export const releaseSchema = z.object({
  id: z.string(),
  contentRevision: z.string(),
  version: optionalText,
  publishedAt: optionalText,
  changelog: optionalText,
  artifacts: z.array(artifactSchema),
  installation: installationSchema,
  dependencies: z
    .array(z.object({}))
    .max(
      0,
      "Dependency installation plans are not supported in this native-source slice",
    )
    .optional(),
});

export const listingSchema = z.object({
  id: z.string(),
  title: z.string().optional().default(""),
  availability: z.enum(["available", "unavailable", "removed"]),
  detailUrl: optionalText,
  description: optionalText,
  descriptionFormat: optionalText,
  author: optionalText,
  hero: optionalText,
  contentType: optionalText,
  isNsfw: z.boolean().nullish(),
  tags: z.array(z.string()).optional().default([]),
  images: z.array(z.string()).optional().default([]),
  homepageUrl: optionalText,
  updatedAt: optionalText,
  release: releaseSchema.nullish(),
  releaseUrl: optionalText,
  releaseHistoryUrl: optionalText,
});

export const catalogPageSchema = z.object({
  snapshotId: optionalText,
  items: z.array(listingSchema),
  nextUrl: optionalText,
  /** Absent and null differ: API pages must end with an explicit null. */
  nextCursor: z.string().nullable().optional(),
});

export type RawDescriptor = z.infer<typeof descriptorSchema>;
export type SourceListing = z.infer<typeof listingSchema>;
export type SourceRelease = z.infer<typeof releaseSchema>;
export type SourceArtifact = SourceRelease["artifacts"][number];
export type SourceInstallation = SourceRelease["installation"];
