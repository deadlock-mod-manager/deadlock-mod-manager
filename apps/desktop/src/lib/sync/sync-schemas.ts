import { steamId64Schema, syncServerInfoSchema } from "@deadlock-mods/shared";
import { z } from "zod";
import type { SyncJoinLink } from "@/types/generated/SyncJoinLink";
import type { SyncLoginCompleted } from "@/types/generated/SyncLoginCompleted";
import type { SyncLoginFailed } from "@/types/generated/SyncLoginFailed";
import type { SyncLoginStatus } from "@/types/generated/SyncLoginStatus";
import type { SyncResponse } from "@/types/generated/SyncResponse";
import type { SyncServerInfo } from "@/types/generated/SyncServerInfo";

export type {
  SyncLoginCompleted,
  SyncLoginFailed,
  SyncLoginStatus,
  SyncServerInfo as SyncServerCheck,
};

export const SYNC_LOGIN_COMPLETED_EVENT = "sync-login-completed";
export const SYNC_LOGIN_FAILED_EVENT = "sync-login-failed";
export const SYNC_JOIN_REQUESTED_EVENT = "sync-join-requested";

const jsonSchema = z.json();
export type JsonValue = z.infer<typeof jsonSchema>;

export const syncLoginStatusSchema = z.object({
  signedIn: z.boolean(),
  steamId: steamId64Schema.nullable(),
}) satisfies z.ZodType<SyncLoginStatus>;

export const syncResponseSchema = z.object({
  status: z.number().int(),
  body: jsonSchema,
}) satisfies z.ZodType<SyncResponse>;

export const syncErrorBodySchema = z.object({
  error: z.string(),
  code: z.string().optional(),
});

export const syncServerCheckSchema = z.discriminatedUnion("status", [
  syncServerInfoSchema
    .pick({ protocol: true })
    .extend({ status: z.literal("ok") }),
  z.object({
    status: z.enum(["unreachable", "notASyncServer", "incompatibleProtocol"]),
  }),
]) satisfies z.ZodType<SyncServerInfo>;

export const syncLoginCompletedSchema = z.object({
  server: z.string(),
  steamId: steamId64Schema,
}) satisfies z.ZodType<SyncLoginCompleted>;

export const syncLoginFailedSchema = z.object({
  server: z.string(),
  reason: z.enum([
    "rejected",
    "unavailable",
    "invalidResponse",
    "storageFailed",
  ]),
}) satisfies z.ZodType<SyncLoginFailed>;

export const syncJoinLinkSchema = z.object({
  server: z.string(),
  code: z.string(),
}) satisfies z.ZodType<SyncJoinLink>;
