import { z } from "zod";

const descriptorUrl = z.string().url().max(2048);
const installId = z.string().min(1).max(256);

export const SourceDirectoryEntrySchema = z.object({
  id: z.string(),
  descriptorUrl: z.string(),
  origin: z.string(),
  sourceId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  iconUrl: z.string().nullable(),
  homepageUrl: z.string().nullable(),
  modCount: z.number().int().nonnegative(),
  contentTypes: z.array(z.string()),
  previewImageUrls: z.array(z.string()),
  lastCatalogChangeAt: z.string().nullable(),
  addCount: z.number().int().nonnegative(),
  reviewState: z.enum(["unreviewed", "approved"]),
  verified: z.boolean().default(false),
});

export const SourceDirectoryListResponseSchema = z.object({
  entries: z.array(SourceDirectoryEntrySchema),
  builders: z.array(SourceDirectoryEntrySchema).default([]),
});

export const SourceDirectorySuggestInputSchema = z.object({
  descriptorUrl,
  installId,
});

export const SourceDirectoryPingInputSchema = z.object({
  descriptorUrl,
});

export const SourceDirectoryReportInputSchema = z.object({
  entryId: z.string().min(1),
  installId,
  reason: z.string().max(500).optional(),
});

export const SourceDirectoryAcceptedResponseSchema = z.object({
  status: z.literal("accepted"),
});

export const SourceDirectoryReportResponseSchema = z.object({
  status: z.enum(["accepted", "duplicate"]),
});

export type SourceDirectoryEntryDto = z.infer<
  typeof SourceDirectoryEntrySchema
>;
export type SourceDirectoryListResponse = z.infer<
  typeof SourceDirectoryListResponseSchema
>;
export type SourceDirectorySuggestInput = z.infer<
  typeof SourceDirectorySuggestInputSchema
>;
export type SourceDirectoryPingInput = z.infer<
  typeof SourceDirectoryPingInputSchema
>;
export type SourceDirectoryReportInput = z.infer<
  typeof SourceDirectoryReportInputSchema
>;
export type SourceDirectoryReportResponse = z.infer<
  typeof SourceDirectoryReportResponseSchema
>;
