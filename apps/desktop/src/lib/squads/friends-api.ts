import {
  FRIEND_V3_ROUTES,
  type FriendModsResponse,
  type FriendRequestsV3Response,
  type FriendSearchResult,
  type FriendsMeV3,
  type FriendsV3Response,
  fillRoute,
  friendModsResponseSchema,
  friendRequestsV3ResponseSchema,
  friendSearchResponseSchema,
  friendsMeV3ResponseSchema,
  friendsV3ResponseSchema,
  type PublishModsResponse,
  publishModsResponseSchema,
  type SendFriendRequestResponse,
  type SendFriendRequestV3Input,
  sendFriendRequestResponseSchema,
  successResponseSchema,
} from "@deadlock-mods/shared";
import {
  DmmRateLimitError,
  DmmRefusalError,
  type DmmRefusalReason,
  dmmRequest,
} from "@/lib/sync/dmm-squads-backend";
import { classifySquadError, type SquadErrorKind } from "./squads-api";

export type FriendErrorKind = SquadErrorKind | DmmRefusalReason | "rateLimited";
export type SendFeedbackError = "self" | "limitReached" | "accountRequired";

/** The DMM API's refusal reason or rate limit when it reported one, so the message can say what to do. */
export const classifyFriendError = (error: Error): FriendErrorKind => {
  if (error instanceof DmmRefusalError) return error.reason;
  if (error instanceof DmmRateLimitError) return "rateLimited";
  return classifySquadError(error);
};

/** Shown under the add form's field instead of in a toast. */
export const isSendFeedbackError = (
  kind: FriendErrorKind,
): kind is SendFeedbackError =>
  kind === "self" || kind === "limitReached" || kind === "accountRequired";

export const getFriendsMe = (): Promise<FriendsMeV3> =>
  dmmRequest("GET", FRIEND_V3_ROUTES.me, friendsMeV3ResponseSchema);

export const listFriends = (): Promise<FriendsV3Response> =>
  dmmRequest("GET", FRIEND_V3_ROUTES.friends, friendsV3ResponseSchema);

export const listFriendRequests = (): Promise<FriendRequestsV3Response> =>
  dmmRequest("GET", FRIEND_V3_ROUTES.requests, friendRequestsV3ResponseSchema);

export const sendFriendRequest = (
  input: SendFriendRequestV3Input,
): Promise<SendFriendRequestResponse> =>
  dmmRequest(
    "POST",
    FRIEND_V3_ROUTES.requests,
    sendFriendRequestResponseSchema,
    input,
  );

export const acceptFriendRequest = async (id: string): Promise<void> => {
  await dmmRequest(
    "POST",
    fillRoute(FRIEND_V3_ROUTES.acceptRequest, { id }),
    successResponseSchema,
  );
};

/** Declines an incoming request or withdraws an outgoing one. */
export const deleteFriendRequest = async (id: string): Promise<void> => {
  await dmmRequest(
    "DELETE",
    fillRoute(FRIEND_V3_ROUTES.request, { id }),
    successResponseSchema,
  );
};

export const removeFriend = async (userId: string): Promise<void> => {
  await dmmRequest(
    "DELETE",
    fillRoute(FRIEND_V3_ROUTES.friend, { userId }),
    successResponseSchema,
  );
};

export const searchFriends = async (
  query: string,
): Promise<FriendSearchResult[]> => {
  const { results } = await dmmRequest(
    "GET",
    `${FRIEND_V3_ROUTES.search}?${new URLSearchParams({ q: query })}`,
    friendSearchResponseSchema,
  );
  return results;
};

/** Turning it off deletes the list the server holds. */
export const setSharesMods = (sharesMods: boolean): Promise<FriendsMeV3> =>
  dmmRequest("PUT", FRIEND_V3_ROUTES.sharesMods, friendsMeV3ResponseSchema, {
    sharesMods,
  });

export const publishMods = (
  remoteIds: string[],
): Promise<PublishModsResponse> =>
  dmmRequest("PUT", FRIEND_V3_ROUTES.myMods, publishModsResponseSchema, {
    remoteIds,
  });

export const listFriendMods = (): Promise<FriendModsResponse> =>
  dmmRequest("GET", FRIEND_V3_ROUTES.friendMods, friendModsResponseSchema);

export const setSearchable = (searchable: boolean): Promise<FriendsMeV3> =>
  dmmRequest("PUT", FRIEND_V3_ROUTES.searchable, friendsMeV3ResponseSchema, {
    searchable,
  });
