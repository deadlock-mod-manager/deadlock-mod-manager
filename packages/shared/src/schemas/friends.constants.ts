export const MAX_FRIENDS = 100;
export const MAX_PENDING_FRIEND_REQUESTS = 50;

/**
 * Squads over the DMM API answer the self-hosted sync routes under this prefix, so the desktop
 * reuses `SYNC_ROUTES` against either backend.
 */
export const DMM_SQUADS_SYNC_PREFIX = "/v2/squads-sync";
/** The one squad the DMM backend lists: the caller and their accepted friends. */
export const DMM_FRIENDS_SQUAD_ID = "dmm-friends";

/** Paths of the friends API; `{name}` segments are filled with `fillRoute`. */
export const FRIEND_ROUTES = {
  me: "/v2/friends/me",
  friends: "/v2/friends",
  friend: "/v2/friends/{steamId}",
  requests: "/v2/friends/requests",
  request: "/v2/friends/requests/{id}",
  acceptRequest: "/v2/friends/requests/{id}/accept",
} as const;
