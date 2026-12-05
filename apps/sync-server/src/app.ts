import type { Database } from "bun:sqlite";
import {
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "@deadlock-mods/common";
import {
  MAX_LOADOUT_BYTES,
  SYNC_AUTH_STEAM_OPENID,
  SYNC_PROTOCOL_VERSION,
  SYNC_ROUTES,
  SYNC_SERVER_APP,
  type SyncServerInfo,
} from "@deadlock-mods/shared";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { canWrite, tolerateWriteFailure } from "./db/database";
import {
  belongsToSquad,
  deleteExpired,
  ensureUser,
  touchUser,
} from "./db/squads";
import {
  LimitReachedError,
  RateLimitError,
  UnsupportedMediaTypeError,
} from "./errors";
import type { AppEnv } from "./http";
import { logger } from "./logger";
import { createAuthRoutes } from "./routes/auth";
import { createInvitationRoutes } from "./routes/invitations";
import { createJoinRoutes } from "./routes/join";
import { createLoadoutRoutes } from "./routes/loadout";
import { createMeRoutes } from "./routes/me";
import { createSquadRoutes } from "./routes/squads";
import { createUserRoutes } from "./routes/users";
import type { OpenIdFields } from "./steam-openid";

/** Leaves room for the JSON envelope around a loadout at its byte cap. */
const MAX_REQUEST_BYTES = 2 * MAX_LOADOUT_BYTES;
const MAX_AUTH_REQUEST_BYTES = 4 * 1024;
const WRITE_PROBE_INTERVAL_MS = 30_000;
const ACCEPT_INVITATION_PATH = /^\/v1\/invitations\/[^/]+\/accept$/;
const DECLINE_INVITATION_PATH = /^\/v1\/invitations\/[^/]+$/;
const SERVER_INFO: SyncServerInfo = {
  app: SYNC_SERVER_APP,
  protocol: SYNC_PROTOCOL_VERSION,
  auth: SYNC_AUTH_STEAM_OPENID,
};

export interface AppOptions {
  db: Database;
  /** Origin the server is reached at: the OpenID realm and the base of sign-in URLs. */
  publicUrl: string;
  /**
   * `allowedSteamIds` are fully admitted in `closed` mode; any other signed-in account may only
   * join a squad, then use the server except creating squads while it belongs to one. `strict`
   * refuses every account outside `allowedSteamIds`, invite codes included.
   */
  accessMode: "strict" | "closed" | "open";
  allowedSteamIds: ReadonlySet<string>;
  /** Auth hook: the caller's SteamID64, or null when the request carries no valid identity. */
  resolveSteamId: (c: Context) => Promise<string | null>;
  resolveClientIp: (c: Context) => string;
  /** Confirms with Steam that it signed an assertion; throws ProviderError when Steam does not answer. */
  verifySteamAssertion: (fields: OpenIdFields) => Promise<boolean>;
  clock: () => number;
}

/** What an account outside the allow-list may do in `closed` mode before it belongs to a squad. */
const isAdmissionRoute = (method: string, path: string): boolean =>
  (method === "POST" &&
    (path === SYNC_ROUTES.joinSquad || ACCEPT_INVITATION_PATH.test(path))) ||
  (method === "GET" && path === SYNC_ROUTES.invitations) ||
  (method === "DELETE" && DECLINE_INVITATION_PATH.test(path));

const errorResponse = (error: Error, c: Context) => {
  if (error instanceof HTTPException) return error.getResponse();
  if (error instanceof ValidationError) {
    return c.json({ error: error.message, code: error.code }, 400);
  }
  if (
    error instanceof UnauthorizedError ||
    error instanceof ForbiddenError ||
    error instanceof NotFoundError ||
    error instanceof LimitReachedError ||
    error instanceof RateLimitError ||
    error instanceof UnsupportedMediaTypeError
  ) {
    return c.json({ error: error.message, code: error.code }, error.status);
  }
  logger.withError(error).error("Unhandled request error");
  return c.json({ error: "Internal server error" }, 500);
};

export const createApp = ({
  db,
  publicUrl,
  accessMode,
  allowedSteamIds,
  resolveSteamId,
  resolveClientIp,
  verifySteamAssertion,
  clock,
}: AppOptions) => {
  const isFullyAdmitted = (steamId: string) =>
    accessMode === "open" || allowedSteamIds.has(steamId);
  let writeProbe = { checkedAt: Number.NEGATIVE_INFINITY, writable: true };

  return new Hono<AppEnv>()
    .get("/health", (c) => {
      const now = clock();
      if (now - writeProbe.checkedAt >= WRITE_PROBE_INTERVAL_MS) {
        writeProbe = { checkedAt: now, writable: canWrite(db, now) };
      }
      return writeProbe.writable
        ? c.json({ status: "ok" })
        : c.json({ status: "degraded" }, 503);
    })
    .get(SYNC_ROUTES.info, (c) => {
      c.header("Cache-Control", "public, max-age=60");
      return c.json(SERVER_INFO);
    })
    .use("/auth/*", bodyLimit({ maxSize: MAX_AUTH_REQUEST_BYTES }))
    .route(
      "/auth",
      createAuthRoutes({
        db,
        publicUrl,
        verifySteamAssertion,
        resolveClientIp,
        mayUseServer: (steamId) =>
          accessMode !== "strict" || allowedSteamIds.has(steamId),
        clock,
      }),
    )
    .use(
      "/v1/*",
      bodyLimit({ maxSize: MAX_REQUEST_BYTES }),
      async (c, next) => {
        const steamId = await resolveSteamId(c);
        if (steamId === null) throw new UnauthorizedError();
        const now = clock();
        tolerateWriteFailure(() => deleteExpired(db, now), now);
        if (!isFullyAdmitted(steamId)) {
          if (accessMode === "strict") {
            throw new ForbiddenError(
              "This server does not accept your account",
            );
          }
          if (
            !isAdmissionRoute(c.req.method, c.req.path) &&
            !belongsToSquad(db, steamId, now)
          ) {
            throw new ForbiddenError(
              "Join a squad with an invite code to use this server",
            );
          }
        }
        tolerateWriteFailure(() => {
          ensureUser(db, steamId, now);
          touchUser(db, steamId, now);
        }, now);
        c.set("steamId", steamId);
        await next();
      },
    )
    .route("/join", createJoinRoutes(publicUrl))
    .route(SYNC_ROUTES.me, createMeRoutes(db, clock))
    .route(
      SYNC_ROUTES.squads,
      createSquadRoutes(db, clock, isFullyAdmitted, publicUrl),
    )
    .route(SYNC_ROUTES.loadout, createLoadoutRoutes(db, clock))
    .route(
      SYNC_ROUTES.users,
      createUserRoutes(
        db,
        clock,
        resolveClientIp,
        isFullyAdmitted,
        // An account the server keeps out has no switch to hide itself, so it is never reported.
        (steamId) =>
          isFullyAdmitted(steamId) ||
          (accessMode === "closed" && belongsToSquad(db, steamId, clock())),
      ),
    )
    .route(SYNC_ROUTES.invitations, createInvitationRoutes(db, clock))
    .onError(errorResponse);
};
