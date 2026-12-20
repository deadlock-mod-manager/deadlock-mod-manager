import {
  FRIEND_ROUTES,
  friendRequestIdParamSchema,
  friendRequestsResponseSchema,
  friendSteamIdParamSchema,
  friendsMeResponseSchema,
  friendsResponseSchema,
  MAX_FRIENDS,
  MAX_PENDING_FRIEND_REQUESTS,
  sendFriendRequestInputSchema,
  sendFriendRequestResponseSchema,
  successResponseSchema,
  toRequest,
} from "@deadlock-mods/shared";
import { ORPCError } from "@orpc/server";
import {
  createUserRateLimitMiddleware,
  protectedProcedure,
} from "../../lib/orpc";
import { hasSteam, toFriend } from "../../services/squads/friends-squad";
import { squads } from "../../services/squads/repository";
import { loadFriendsView } from "../../services/squads/squad-caller";
import { squadProcedure } from "../../services/squads/squad-procedure";

const requestRateLimit = createUserRateLimitMiddleware({
  maxRequests: 20,
  windowSeconds: 3600,
});

export const friendsRouter = {
  getFriendsMe: protectedProcedure
    .route({ method: "GET", path: FRIEND_ROUTES.me })
    .output(friendsMeResponseSchema)
    .handler(async ({ context }) => ({
      steamId: await squads.steamIdOf(context.session.user.id),
    })),

  listFriends: protectedProcedure
    .route({ method: "GET", path: FRIEND_ROUTES.friends })
    .output(friendsResponseSchema)
    .handler(async ({ context }) => {
      const userId = context.session.user.id;
      const steamId = await squads.steamIdOf(userId);
      if (!steamId) return { steamId: null, friends: [] };
      const { profile, friends, now } = await loadFriendsView(squads, userId);
      return {
        steamId,
        friends: friends
          .filter(hasSteam)
          .map((friend) => toFriend({ steamId, profile }, friend, now)),
      };
    }),

  listFriendRequests: protectedProcedure
    .route({ method: "GET", path: FRIEND_ROUTES.requests })
    .output(friendRequestsResponseSchema)
    .handler(async ({ context }) => {
      const { incoming, outgoing } = await squads.listRequests(
        context.session.user.id,
      );
      return {
        incoming: incoming.filter(hasSteam).map(toRequest),
        outgoing: outgoing.filter(hasSteam).map(toRequest),
      };
    }),

  sendFriendRequest: squadProcedure
    .use(requestRateLimit)
    .route({ method: "POST", path: FRIEND_ROUTES.requests })
    .input(sendFriendRequestInputSchema)
    .output(sendFriendRequestResponseSchema)
    .handler(async ({ input, context: { squadCaller } }) => {
      if (input.steamId === squadCaller.steamId) {
        throw new ORPCError("BAD_REQUEST", {
          message: "You can't add yourself",
        });
      }
      const target = await squads.findBySteamId(input.steamId);
      // Answers as if sent, so below the sender's limits the response doesn't tell whether the Steam ID uses DMM.
      if (!target) return { result: "sent" };
      const result = await squads.sendRequest(
        squadCaller.userId,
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

  acceptFriendRequest: squadProcedure
    .route({ method: "POST", path: FRIEND_ROUTES.acceptRequest })
    .input(friendRequestIdParamSchema)
    .output(successResponseSchema)
    .handler(async ({ input, context: { squadCaller } }) => {
      const result = await squads.acceptRequest(
        squadCaller.userId,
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

  deleteFriendRequest: protectedProcedure
    .route({ method: "DELETE", path: FRIEND_ROUTES.request })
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

  removeFriend: protectedProcedure
    .route({ method: "DELETE", path: FRIEND_ROUTES.friend })
    .input(friendSteamIdParamSchema)
    .output(successResponseSchema)
    .handler(async ({ input, context }) => {
      const friend = await squads.findBySteamId(input.steamId);
      const removed =
        friend !== null &&
        (await squads.removeFriend(context.session.user.id, friend.userId));
      if (!removed) throw new ORPCError("NOT_FOUND");
      return { success: true };
    }),
};
