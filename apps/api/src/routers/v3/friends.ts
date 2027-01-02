import type { FriendTarget } from "@deadlock-mods/database";
import {
  displayNameSchema,
  FRIEND_V3_ROUTES,
  friendModsResponseSchema,
  friendRequestIdParamSchema,
  friendRequestsV3ResponseSchema,
  friendSearchQuerySchema,
  friendSearchResponseSchema,
  friendsMeV3ResponseSchema,
  friendsV3ResponseSchema,
  friendUserIdParamSchema,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_FRIENDS,
  MAX_PENDING_FRIEND_REQUESTS,
  NAME_SEARCH_MAX_RESULTS,
  publishModsInputSchema,
  publishModsResponseSchema,
  type SendFriendRequestV3Input,
  sendFriendRequestResponseSchema,
  sendFriendRequestV3InputSchema,
  strangerAvatarUrl,
  successResponseSchema,
  toRequestV3,
  updateSearchableInputSchema,
  updateSharesModsInputSchema,
} from "@deadlock-mods/shared";
import { ORPCError, os } from "@orpc/server";
import type { Context, Session } from "../../lib/context";
import {
  createRateLimitMiddleware,
  createUserRateLimitMiddleware,
  protectedProcedure,
} from "../../lib/orpc";
import { checkDistinctLimit } from "../../lib/rate-limiter";
import { toFriendV3 } from "../../services/squads/friends-squad";
import { squads } from "../../services/squads/repository";
import { loadFriendsView } from "../../services/squads/squad-caller";

/** Email sign-ups cost nothing and are never verified, so they would make the per-user limits meaningless. */
const ACCOUNT_PROVIDERS = ["steam", "discord", "github"] as const;

const SEARCH_WINDOW_SECONDS = 600;
const SEARCH_DISTINCT_WINDOW_SECONDS = 24 * 60 * 60;
const MAX_DISTINCT_SEARCHES = 200;

const requireLinkedAccount = os
  .$context<Context & { session: Session }>()
  .middleware(async ({ context, next }) => {
    if (
      !(await squads.hasAccountOf(context.session.user.id, ACCOUNT_PROVIDERS))
    ) {
      throw new ORPCError("FORBIDDEN", {
        message: "Link a Steam, Discord or GitHub account to add friends",
        data: { reason: "accountRequired" },
      });
    }
    return next({});
  });

const sendUserRateLimit = createUserRateLimitMiddleware({
  maxRequests: 20,
  windowSeconds: 3600,
});
const sendIpRateLimit = createRateLimitMiddleware({
  maxRequests: 60,
  windowSeconds: 3600,
});
const searchUserRateLimit = createUserRateLimitMiddleware({
  maxRequests: 30,
  windowSeconds: SEARCH_WINDOW_SECONDS,
});
const searchIpRateLimit = createRateLimitMiddleware({
  maxRequests: 90,
  windowSeconds: SEARCH_WINDOW_SECONDS,
});
const searchableRateLimit = createUserRateLimitMiddleware({
  maxRequests: 20,
  windowSeconds: 600,
});
const sharesModsRateLimit = createUserRateLimitMiddleware({
  maxRequests: 20,
  windowSeconds: 600,
});
const publishModsRateLimit = createUserRateLimitMiddleware({
  maxRequests: 60,
  windowSeconds: 600,
});

const findTarget = (
  input: SendFriendRequestV3Input,
): Promise<FriendTarget | null> => {
  switch (input.kind) {
    case "steam":
      return squads.findBySteamId(input.steamId);
    case "discordId":
      return squads.findByDiscordId(input.discordId);
    case "discordUsername":
      return squads.findByDiscordUsername(input.username);
    case "user":
      return squads.findSearchableUser(input.userId);
  }
};

const isSelf = (
  input: SendFriendRequestV3Input,
  target: FriendTarget | null,
  userId: string,
): boolean =>
  target?.userId === userId ||
  (input.kind === "user" && input.userId === userId);

const loadFriendsMe = async (userId: string) => {
  const [steamId, discord, profile, sharesMods] = await Promise.all([
    squads.steamIdOf(userId),
    squads.findDiscordIdentity(userId),
    squads.findProfile(userId),
    squads.sharesMods(userId),
  ]);
  return {
    userId,
    steamId,
    discordId: discord?.discordId ?? null,
    discordUsername: discord?.username ?? null,
    searchable: profile?.searchable ?? false,
    displayName: profile?.displayName ?? null,
    sharesMods,
  };
};

/** Friends keyed on the DMM user, so people without Steam can add each other. */
export const friendsV3Router = {
  getFriendsMeV3: protectedProcedure
    .route({ method: "GET", path: FRIEND_V3_ROUTES.me })
    .output(friendsMeV3ResponseSchema)
    .handler(async ({ context }) => loadFriendsMe(context.session.user.id)),

  setFriendsSearchableV3: protectedProcedure
    .use(searchableRateLimit)
    .route({ method: "PUT", path: FRIEND_V3_ROUTES.searchable })
    .input(updateSearchableInputSchema)
    .output(friendsMeV3ResponseSchema)
    .handler(async ({ input, context }) => {
      const { id: userId, name } = context.session.user;
      if (!input.searchable) {
        await squads.updateProfile(userId, { searchable: false });
        return await loadFriendsMe(userId);
      }
      const profile = await squads.findProfile(userId);
      // Search matches the chosen name, so turning it on without one starts from the account name.
      const displayName =
        profile?.displayName ??
        displayNameSchema.safeParse(name?.slice(0, MAX_DISPLAY_NAME_LENGTH))
          .data;
      await squads.updateProfile(userId, { searchable: true, displayName });
      return await loadFriendsMe(userId);
    }),

  setFriendsSharesModsV3: protectedProcedure
    .use(sharesModsRateLimit)
    .route({ method: "PUT", path: FRIEND_V3_ROUTES.sharesMods })
    .input(updateSharesModsInputSchema)
    .output(friendsMeV3ResponseSchema)
    .handler(async ({ input, context }) => {
      const userId = context.session.user.id;
      await squads.setSharesMods(userId, input.sharesMods);
      return await loadFriendsMe(userId);
    }),

  publishFriendsModsV3: protectedProcedure
    .use(publishModsRateLimit)
    .route({ method: "PUT", path: FRIEND_V3_ROUTES.myMods })
    .input(publishModsInputSchema)
    .output(publishModsResponseSchema)
    .handler(async ({ input, context }) => ({
      sharing: await squads.publishMods(
        context.session.user.id,
        input.remoteIds,
        new Date(),
      ),
    })),

  listFriendModsV3: protectedProcedure
    .route({ method: "GET", path: FRIEND_V3_ROUTES.friendMods })
    .output(friendModsResponseSchema)
    .handler(async ({ context }) => {
      const rows = await squads.listFriendMods(context.session.user.id);
      return {
        friends: rows.map((row) => ({
          userId: row.userId,
          name: row.displayName ?? row.name,
          avatarUrl: row.image,
          remoteIds: row.remoteIds,
        })),
      };
    }),

  listFriendsV3: protectedProcedure
    .route({ method: "GET", path: FRIEND_V3_ROUTES.friends })
    .output(friendsV3ResponseSchema)
    .handler(async ({ context }) => {
      const userId = context.session.user.id;
      const [steamId, { profile, friends, now }] = await Promise.all([
        squads.steamIdOf(userId),
        loadFriendsView(squads, userId),
      ]);
      return {
        friends: friends.map((friend) =>
          toFriendV3({ steamId, profile }, friend, now),
        ),
      };
    }),

  listFriendRequestsV3: protectedProcedure
    .route({ method: "GET", path: FRIEND_V3_ROUTES.requests })
    .output(friendRequestsV3ResponseSchema)
    .handler(async ({ context }) => {
      const { incoming, outgoing } = await squads.listRequests(
        context.session.user.id,
      );
      return {
        incoming: incoming.map(toRequestV3),
        outgoing: outgoing.map(toRequestV3),
      };
    }),

  sendFriendRequestV3: protectedProcedure
    .use(sendIpRateLimit)
    .use(sendUserRateLimit)
    .use(requireLinkedAccount)
    .route({ method: "POST", path: FRIEND_V3_ROUTES.requests })
    .input(sendFriendRequestV3InputSchema)
    .output(sendFriendRequestResponseSchema)
    .handler(async ({ input, context }) => {
      const userId = context.session.user.id;
      const target = await findTarget(input);
      if (isSelf(input, target, userId)) {
        throw new ORPCError("BAD_REQUEST", {
          message: "You can't add yourself",
          data: { reason: "self" },
        });
      }
      // Answers as if sent, so the response alone doesn't tell whether the identifier uses DMM; the outgoing list still does.
      if (!target) return { result: "sent" };
      const result = await squads.sendRequest(
        userId,
        target.userId,
        {
          pendingLimit: MAX_PENDING_FRIEND_REQUESTS,
          friendLimit: MAX_FRIENDS,
        },
        new Date(),
      );
      if (result === "targetFull") return { result: "sent" };
      if (result === "limitReached") {
        throw new ORPCError("FORBIDDEN", {
          message: `Up to ${MAX_FRIENDS} friends and ${MAX_PENDING_FRIEND_REQUESTS} open requests`,
          data: { reason: "limitReached" },
        });
      }
      return { result };
    }),

  acceptFriendRequestV3: protectedProcedure
    .route({ method: "POST", path: FRIEND_V3_ROUTES.acceptRequest })
    .input(friendRequestIdParamSchema)
    .output(successResponseSchema)
    .handler(async ({ input, context }) => {
      const result = await squads.acceptRequest(
        context.session.user.id,
        input.id,
        MAX_FRIENDS,
        new Date(),
      );
      if (result === "notFound") throw new ORPCError("NOT_FOUND");
      if (result === "limitReached") {
        throw new ORPCError("FORBIDDEN", {
          message: `Up to ${MAX_FRIENDS} friends`,
          data: { reason: "limitReached" },
        });
      }
      return { success: true };
    }),

  deleteFriendRequestV3: protectedProcedure
    .route({ method: "DELETE", path: FRIEND_V3_ROUTES.request })
    .input(friendRequestIdParamSchema)
    .output(successResponseSchema)
    .handler(async ({ input, context }) => {
      const deleted = await squads.deleteRequest(
        context.session.user.id,
        input.id,
      );
      if (!deleted) throw new ORPCError("NOT_FOUND");
      return { success: true };
    }),

  removeFriendV3: protectedProcedure
    .route({ method: "DELETE", path: FRIEND_V3_ROUTES.friend })
    .input(friendUserIdParamSchema)
    .output(successResponseSchema)
    .handler(async ({ input, context }) => {
      const removed = await squads.removeFriend(
        context.session.user.id,
        input.userId,
      );
      if (!removed) throw new ORPCError("NOT_FOUND");
      return { success: true };
    }),

  searchFriendsV3: protectedProcedure
    .use(searchIpRateLimit)
    .use(searchUserRateLimit)
    .use(requireLinkedAccount)
    .route({ method: "GET", path: FRIEND_V3_ROUTES.search })
    .input(friendSearchQuerySchema)
    .output(friendSearchResponseSchema)
    .handler(async ({ input, context }) => {
      const userId = context.session.user.id;
      const admitted = await checkDistinctLimit(
        `friends.search:${userId}`,
        {
          maxDistinct: MAX_DISTINCT_SEARCHES,
          windowSeconds: SEARCH_DISTINCT_WINDOW_SECONDS,
        },
        [input.q.toLowerCase()],
      );
      if (!admitted) {
        throw new ORPCError("TOO_MANY_REQUESTS", {
          message: "Too many different names searched, try again later",
        });
      }
      const rows = await squads.searchByName(
        userId,
        input.q,
        NAME_SEARCH_MAX_RESULTS,
      );
      return {
        results: rows.map((row) => ({
          userId: row.userId,
          name: row.displayName ?? row.name,
          avatarUrl: strangerAvatarUrl(row.image),
        })),
      };
    }),
};
