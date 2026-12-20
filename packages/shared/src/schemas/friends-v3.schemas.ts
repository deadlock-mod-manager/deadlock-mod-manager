import { z } from "zod";
import { steamId64Schema } from "./loadout.schemas";
import { gameActivitySchema } from "./squad.schemas";

/** Friends keyed on the DMM user; Steam is optional and only gates match detection and Squads. */
export const FRIEND_V3_ROUTES = {
  me: "/v3/friends/me",
  friends: "/v3/friends",
  friend: "/v3/friends/{userId}",
  requests: "/v3/friends/requests",
  request: "/v3/friends/requests/{id}",
  acceptRequest: "/v3/friends/requests/{id}/accept",
  search: "/v3/friends/search",
  searchable: "/v3/friends/me/searchable",
} as const;

export const userIdSchema = z.string().min(1).max(64);

/** Discord snowflakes. A personal SteamID64 has the same shape, so callers tell the two apart before sending. */
export const discordIdSchema = z.string().regex(/^\d{17,20}$/);

/** Discord's post-2023 unique usernames: lowercase letters, digits, `_` and `.`. */
export const discordUsernameSchema = z.string().regex(/^[a-z0-9_.]{2,32}$/);

export const NAME_SEARCH_MIN_LENGTH = 3;
export const NAME_SEARCH_MAX_RESULTS = 8;

export const sendFriendRequestV3InputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("steam"), steamId: steamId64Schema }),
  z.object({ kind: z.literal("discordId"), discordId: discordIdSchema }),
  z.object({
    kind: z.literal("discordUsername"),
    username: discordUsernameSchema,
  }),
  z.object({ kind: z.literal("user"), userId: userIdSchema }),
]);
export type SendFriendRequestV3Input = z.infer<
  typeof sendFriendRequestV3InputSchema
>;

export const friendUserIdParamSchema = z.object({ userId: userIdSchema });

/** Name and avatar come from the friend's DMM account; `steamId` is null until they link Steam. */
export const friendV3Schema = z.object({
  userId: userIdSchema,
  steamId: steamId64Schema.nullable(),
  name: z.string(),
  avatarUrl: z.string().nullable(),
  online: z.boolean(),
  inGame: z.boolean(),
  activity: gameActivitySchema.nullable(),
  playingWithMe: z.boolean(),
  since: z.string(),
});

export const friendRequestV3Schema = z.object({
  id: z.string(),
  userId: userIdSchema,
  name: z.string(),
  avatarUrl: z.string().nullable(),
  createdAt: z.string(),
});

export const friendRequestsV3ResponseSchema = z.object({
  incoming: z.array(friendRequestV3Schema),
  outgoing: z.array(friendRequestV3Schema),
});

export const friendsV3ResponseSchema = z.object({
  friends: z.array(friendV3Schema),
});

/**
 * How friends can find the caller: the Steam and Discord identifiers they can share,
 * and the opt-in name search with the name it matches.
 */
export const friendsMeV3ResponseSchema = z.object({
  userId: userIdSchema,
  steamId: steamId64Schema.nullable(),
  discordId: discordIdSchema.nullable(),
  discordUsername: z.string().nullable(),
  searchable: z.boolean(),
  displayName: z.string().nullable(),
});
export type FriendsMeV3 = z.infer<typeof friendsMeV3ResponseSchema>;

export const friendSearchQuerySchema = z.object({
  q: z.string().trim().min(NAME_SEARCH_MIN_LENGTH).max(32),
});

/** Only people who turned on name search; never carries Steam or Discord identifiers. */
export const friendSearchResultSchema = z.object({
  userId: userIdSchema,
  name: z.string(),
  avatarUrl: z.string().nullable(),
});

export const friendSearchResponseSchema = z.object({
  results: z.array(friendSearchResultSchema).max(NAME_SEARCH_MAX_RESULTS),
});

export const updateSearchableInputSchema = z.object({
  searchable: z.boolean(),
});

export type FriendV3 = z.infer<typeof friendV3Schema>;
export type FriendRequestV3 = z.infer<typeof friendRequestV3Schema>;
export type FriendRequestsV3Response = z.infer<
  typeof friendRequestsV3ResponseSchema
>;
export type FriendsV3Response = z.infer<typeof friendsV3ResponseSchema>;
export type FriendSearchResult = z.infer<typeof friendSearchResultSchema>;
