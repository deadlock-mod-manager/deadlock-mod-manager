import {
  FRIEND_ROUTES,
  type FriendRequestsResponse,
  type FriendsResponse,
  friendRequestsResponseSchema,
  friendsResponseSchema,
  type SendFriendRequestResponse,
  sendFriendRequestResponseSchema,
} from "@deadlock-mods/shared";
import { z } from "zod";
import { dmmRequest } from "@/lib/sync/dmm-squads-backend";

const success = z.object({ success: z.boolean() });

export const listFriends = (): Promise<FriendsResponse> =>
  dmmRequest("GET", FRIEND_ROUTES.friends, friendsResponseSchema);

export const listFriendRequests = (): Promise<FriendRequestsResponse> =>
  dmmRequest("GET", FRIEND_ROUTES.requests, friendRequestsResponseSchema);

export const sendFriendRequest = (
  steamId: string,
): Promise<SendFriendRequestResponse> =>
  dmmRequest("POST", FRIEND_ROUTES.requests, sendFriendRequestResponseSchema, {
    steamId,
  });

export const acceptFriendRequest = async (requestId: string): Promise<void> => {
  await dmmRequest(
    "POST",
    `${FRIEND_ROUTES.requests}/${encodeURIComponent(requestId)}/accept`,
    success,
  );
};

/** Declines an incoming request or withdraws an outgoing one. */
export const deleteFriendRequest = async (requestId: string): Promise<void> => {
  await dmmRequest(
    "DELETE",
    `${FRIEND_ROUTES.requests}/${encodeURIComponent(requestId)}`,
    success,
  );
};

export const removeFriend = async (steamId: string): Promise<void> => {
  await dmmRequest(
    "DELETE",
    `${FRIEND_ROUTES.friends}/${encodeURIComponent(steamId)}`,
    success,
  );
};
