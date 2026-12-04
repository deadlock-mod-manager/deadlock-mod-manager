import {
  db,
  type SquadRequestRow,
  SquadRepository,
} from "@deadlock-mods/database";
import {
  FRIEND_ROUTES,
  type FriendRequest,
  friendRequestIdParamSchema,
  friendRequestsResponseSchema,
  friendSteamIdParamSchema,
  friendsMeResponseSchema,
  friendsResponseSchema,
  MAX_FRIENDS,
  MAX_PENDING_FRIEND_REQUESTS,
  sendFriendRequestInputSchema,
  sendFriendRequestResponseSchema,
} from "@deadlock-mods/shared";
import { ORPCError } from "@orpc/server";
import { z } from "zod";
import { createRateLimitMiddleware, protectedProcedure } from "../../lib/orpc";
import { toFriend } from "../../lib/squads/friends-squad";
import {
  loadFriendsView,
  requireSquadCaller,
} from "../../lib/squads/squad-caller";

const squads = new SquadRepository(db);

const requestRateLimit = createRateLimitMiddleware({
  maxRequests: 20,
  windowSeconds: 3600,
});

const toRequest = (row: SquadRequestRow): FriendRequest => ({
  id: row.id,
  steamId: row.steamId,
  name: row.name,
  avatarUrl: row.image,
  createdAt: row.createdAt.toISOString(),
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
        friends: friends.map((friend) =>
          toFriend({ steamId, profile }, friend, now),
        ),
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
        incoming: incoming.map(toRequest),
        outgoing: outgoing.map(toRequest),
      };
    }),

  sendFriendRequest: protectedProcedure
    .use(requestRateLimit)
    .route({ method: "POST", path: FRIEND_ROUTES.requests })
    .input(sendFriendRequestInputSchema)
    .output(sendFriendRequestResponseSchema)
    .handler(async ({ input, context }) => {
      const caller = await requireSquadCaller(squads, context.session.user.id);
      if (input.steamId === caller.steamId) {
        throw new ORPCError("BAD_REQUEST", {
          message: "You can't add yourself",
        });
      }
      const target = await squads.findBySteamId(input.steamId);
      // Answers as if sent, so below the sender's limits the response doesn't tell whether the Steam ID uses DMM.
      if (!target) return { result: "sent" };
      const result = await squads.sendRequest(caller.userId, target.userId, {
        pendingLimit: MAX_PENDING_FRIEND_REQUESTS,
        friendLimit: MAX_FRIENDS,
      });
      if (result === "targetFull") return { result: "sent" };
      if (result === "limitReached") {
        throw new ORPCError("FORBIDDEN", {
          message: `Up to ${MAX_FRIENDS} friends and ${MAX_PENDING_FRIEND_REQUESTS} open requests`,
          data: { reason: "limitReached" },
        });
      }
      return { result };
    }),

  acceptFriendRequest: protectedProcedure
    .route({
      method: "POST",
      path: `${FRIEND_ROUTES.requests}/{id}/accept`,
    })
    .input(friendRequestIdParamSchema)
    .output(z.object({ success: z.boolean() }))
    .handler(async ({ input, context }) => {
      const caller = await requireSquadCaller(squads, context.session.user.id);
      const result = await squads.acceptRequest(
        caller.userId,
        input.id,
        MAX_FRIENDS,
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
    .route({ method: "DELETE", path: `${FRIEND_ROUTES.requests}/{id}` })
    .input(friendRequestIdParamSchema)
    .output(z.object({ success: z.boolean() }))
    .handler(async ({ input, context }) => {
      const deleted = await squads.deleteRequest(
        context.session.user.id,
        input.id,
      );
      if (!deleted) throw new ORPCError("NOT_FOUND");
      return { success: true };
    }),

  removeFriend: protectedProcedure
    .route({ method: "DELETE", path: `${FRIEND_ROUTES.friends}/{steamId}` })
    .input(friendSteamIdParamSchema)
    .output(z.object({ success: z.boolean() }))
    .handler(async ({ input, context }) => {
      const friend = await squads.findBySteamId(input.steamId);
      const removed =
        friend !== null &&
        (await squads.removeFriend(context.session.user.id, friend.userId));
      if (!removed) throw new ORPCError("NOT_FOUND");
      return { success: true };
    }),
};
