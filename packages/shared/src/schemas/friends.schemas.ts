import { z } from "zod";
import { steamId64Schema } from "./loadout.schemas";
import { gameActivitySchema } from "./squad.schemas";

export const sendFriendRequestInputSchema = z.object({
  steamId: steamId64Schema,
});

export const friendRequestIdParamSchema = z.object({
  id: z.string().min(1).max(64),
});

export const friendSteamIdParamSchema = z.object({
  steamId: steamId64Schema,
});

/** Name and avatar come from the friend's DMM account and are not verified against Steam. */
export const friendSchema = z.object({
  steamId: steamId64Schema,
  name: z.string(),
  avatarUrl: z.string().nullable(),
  online: z.boolean(),
  inGame: z.boolean(),
  activity: gameActivitySchema.nullable(),
  playingWithMe: z.boolean(),
  since: z.string(),
});

export const friendRequestSchema = z.object({
  id: z.string(),
  steamId: steamId64Schema,
  name: z.string(),
  avatarUrl: z.string().nullable(),
  createdAt: z.string(),
});

export const friendRequestsResponseSchema = z.object({
  incoming: z.array(friendRequestSchema),
  outgoing: z.array(friendRequestSchema),
});

export const friendsResponseSchema = z.object({
  /** Null until the caller links a Steam account to their DMM account. */
  steamId: steamId64Schema.nullable(),
  friends: z.array(friendSchema),
});

/** Null until the caller links a Steam account to their DMM account. */
export const friendsMeResponseSchema = z.object({
  steamId: steamId64Schema.nullable(),
});

/**
 * `sent` also covers a Steam ID without a DMM account, so an answer never reveals who uses DMM.
 * `accepted` means the other person had already asked, so the request became a friendship.
 */
export const sendFriendRequestResponseSchema = z.object({
  result: z.enum(["sent", "accepted", "alreadyFriends"]),
});

export const successResponseSchema = z.object({ success: z.boolean() });

export type Friend = z.infer<typeof friendSchema>;
export type FriendRequest = z.infer<typeof friendRequestSchema>;
export type FriendRequestsResponse = z.infer<
  typeof friendRequestsResponseSchema
>;
export type FriendsResponse = z.infer<typeof friendsResponseSchema>;
export type SendFriendRequestResponse = z.infer<
  typeof sendFriendRequestResponseSchema
>;
