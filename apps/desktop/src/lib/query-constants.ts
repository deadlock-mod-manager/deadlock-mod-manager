export const STALE_TIME_API = 5 * 60 * 1000;
export const STALE_TIME_UPDATER = 15 * 60 * 1000;
export const STALE_TIME_LOCAL = 2 * 60 * 1000;
export const STALE_TIME_POLL = 2000;

export const GC_TIME_API = 10 * 60 * 1000;
export const GC_TIME_UPDATER = 30 * 60 * 1000;

export const API_HEALTH_QUERY_KEY = ["api-health"] as const;
export const AUTH_HEALTH_QUERY_KEY = ["auth-health"] as const;
// Every open client runs these checks against the production origin, so a
// service showing healthy is rechecked only after no other request to it has
// been answered for this long.
export const HEALTH_CONFIRM_INTERVAL = 15 * 60 * 1000;
// Answered requests cannot show that Redis is down, so a healthy service still
// gets a real check this often.
export const HEALTH_VERIFY_INTERVAL = 60 * 60 * 1000;
export const HEALTH_UNHEALTHY_INTERVAL = 5 * 60 * 1000;
export const HEALTH_MIN_CHECK_GAP = 60 * 1000;
export const HEALTH_DUE_POLL_INTERVAL = 60 * 1000;
// A cached health response can read online while auth is down, so a failed
// session lookup retries on its own instead of waiting for auth to go offline
// and come back.
export const REFETCH_INTERVAL_SESSION_RETRY = 5 * 60 * 1000;
// Squads servers can be self-hosted, so their polls stay this slow.
export const REFETCH_INTERVAL_SQUADS = 30 * 1000;
// The friends panel is open briefly and only talks to the DMM API.
export const REFETCH_INTERVAL_FRIENDS_PANEL = 10 * 1000;
// Every signed-in client checks for incoming friend requests, also while the
// friends panel is closed, so regaining focus rechecks at most once a minute.
export const REFETCH_INTERVAL_FRIEND_REQUESTS = 5 * 60 * 1000;
export const STALE_TIME_FRIEND_REQUESTS = 60 * 1000;
// Friends' mod lists mark the catalog's cards and rarely change.
export const REFETCH_INTERVAL_FRIEND_MODS = 5 * 60 * 1000;
export const STALE_TIME_FRIEND_MODS = 60 * 1000;
export const REFETCH_INTERVAL_MOD_UPDATES = 5 * 60 * 1000;
export const REFETCH_INTERVAL_CATALOG_SYNC = 30 * 60 * 1000;
export const REFETCH_JITTER_CATALOG_SYNC = 5 * 60 * 1000;
// GameBanana asked managers to check the Remote Install queue every 5 minutes.
export const REFETCH_INTERVAL_REMOTE_INSTALL = 5 * 60 * 1000;
