import { z } from "zod";
import { steamId64Schema } from "./loadout.schemas";

export const SYNC_LOGIN_SECRET_MIN_LENGTH = 43;
export const SYNC_LOGIN_SECRET_MAX_LENGTH = 256;
export const SYNC_LOGIN_CHALLENGE_PATTERN = /^[0-9a-f]{64}$/;
export const SYNC_LOGIN_CODE_PATTERN = /^[\w-]{43}$/;

/** Path of the desktop deep link (`deadlock-mod-manager://<path>`) that the sign-in page opens. */
export const SYNC_LOGIN_CALLBACK_PATH = "sync/callback";
export const SYNC_LOGIN_CALLBACK_CODE_PARAM = "code";
export const SYNC_LOGIN_CALLBACK_STATE_PARAM = "state";
export const SYNC_LOGIN_CALLBACK_SERVER_PARAM = "server";
/** Path of the desktop deep link that the squad invite landing page opens; it reuses the `server` and `code` params. */
export const SYNC_JOIN_CALLBACK_PATH = "sync/join";

/** Identifies a sync server in its public `GET /info` answer. */
export const SYNC_SERVER_APP = "deadlock-mod-manager-sync";
/** Bumped on breaking changes to the sync API; clients only talk to servers with the same version. */
export const SYNC_PROTOCOL_VERSION = 1;
/** How the self-hosted server signs users in; servers that predate the field use it too. */
export const SYNC_AUTH_STEAM_OPENID = "steam-openid";

/** Paths of the sync API, shared by the desktop client and the self-hosted server; `{name}` segments are filled with `fillRoute`. */
export const SYNC_ROUTES = {
  info: "/info",
  me: "/v1/me",
  myStatus: "/v1/me/status",
  loadout: "/v1/loadout",
  squads: "/v1/squads",
  joinSquad: "/v1/squads/join",
  squad: "/v1/squads/{squadId}",
  squadInvites: "/v1/squads/{squadId}/invites",
  squadLeave: "/v1/squads/{squadId}/leave",
  squadMember: "/v1/squads/{squadId}/members/{steamId}",
  squadMe: "/v1/squads/{squadId}/me",
  squadPicks: "/v1/squads/{squadId}/picks",
  squadPick: "/v1/squads/{squadId}/picks/{remoteId}",
  squadPickUses: "/v1/squads/{squadId}/picks/uses",
  squadInvitations: "/v1/squads/{squadId}/invitations",
  squadInvitation: "/v1/squads/{squadId}/invitations/{steamId}",
  invitations: "/v1/invitations",
  invitation: "/v1/invitations/{squadId}",
  acceptInvitation: "/v1/invitations/{squadId}/accept",
  users: "/v1/users",
  userLookup: "/v1/users/lookup",
} as const;

/** `auth` is a string, not an enum, so a client keeps parsing servers that add another sign-in. */
export const syncServerInfoSchema = z.object({
  app: z.literal(SYNC_SERVER_APP),
  protocol: z.number().int(),
  auth: z.string().default(SYNC_AUTH_STEAM_OPENID),
});
export type SyncServerInfo = z.infer<typeof syncServerInfoSchema>;

export const syncGeneratedTokenSchema = z
  .string()
  .regex(SYNC_LOGIN_CODE_PATTERN);

/** `challenge` is the lowercase hex SHA-256 of the `secret` later sent to exchange. */
export const startLoginInputSchema = z.object({
  challenge: z.string().regex(SYNC_LOGIN_CHALLENGE_PATTERN),
});
export type StartLoginInput = z.infer<typeof startLoginInputSchema>;

export const startLoginResponseSchema = z.object({ url: z.string() });
export type StartLoginResponse = z.infer<typeof startLoginResponseSchema>;

export const exchangeLoginInputSchema = z.object({
  code: syncGeneratedTokenSchema,
  secret: z
    .string()
    .min(SYNC_LOGIN_SECRET_MIN_LENGTH)
    .max(SYNC_LOGIN_SECRET_MAX_LENGTH),
});
export type ExchangeLoginInput = z.infer<typeof exchangeLoginInputSchema>;

export const exchangeLoginResponseSchema = z.object({
  token: syncGeneratedTokenSchema,
  steamId: steamId64Schema,
  expiresAt: z.string().datetime(),
});
export type ExchangeLoginResponse = z.infer<typeof exchangeLoginResponseSchema>;
