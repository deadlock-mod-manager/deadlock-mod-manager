import { steamId64Schema, syncServerInfoSchema } from "@deadlock-mods/shared";
import { z } from "zod";

export const SYNC_LOGIN_COMPLETED_EVENT = "sync-login-completed";
export const SYNC_LOGIN_FAILED_EVENT = "sync-login-failed";
export const SYNC_JOIN_REQUESTED_EVENT = "sync-join-requested";

const jsonSchema = z.json();
export type JsonValue = z.infer<typeof jsonSchema>;

export const syncLoginStatusSchema = z.object({
  signedIn: z.boolean(),
  steamId: steamId64Schema.nullable(),
});
export type SyncLoginStatus = z.infer<typeof syncLoginStatusSchema>;

export const syncResponseSchema = z.object({
  status: z.number().int(),
  body: jsonSchema,
});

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
]);
export type SyncServerCheck = z.infer<typeof syncServerCheckSchema>;

export const syncLoginCompletedSchema = z.object({
  server: z.string(),
  steamId: steamId64Schema,
});
export type SyncLoginCompleted = z.infer<typeof syncLoginCompletedSchema>;

export const syncLoginFailedSchema = z.object({
  server: z.string(),
  reason: z.enum([
    "rejected",
    "unavailable",
    "invalidResponse",
    "storageFailed",
  ]),
});
export type SyncLoginFailed = z.infer<typeof syncLoginFailedSchema>;

export const syncJoinLinkSchema = z.object({
  server: z.string(),
  code: z.string(),
});
