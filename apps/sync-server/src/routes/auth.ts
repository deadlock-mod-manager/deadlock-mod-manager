import type { Database } from "bun:sqlite";
import { timingSafeEqual } from "node:crypto";
import { ProviderError, UnauthorizedError } from "@deadlock-mods/common";
import {
  exchangeLoginInputSchema,
  startLoginInputSchema,
  syncGeneratedTokenSchema,
} from "@deadlock-mods/shared";
import { type Context, Hono } from "hono";
import { createAttemptLimiter } from "../attempt-limiter";
import {
  attachLoginCode,
  deleteToken,
  discardPendingLogin,
  insertPendingLogin,
  insertToken,
  isAwaitingSteam,
  LOGIN_TTL_MS,
  redeemLoginCode,
  touchToken,
} from "../db/logins";
import { RateLimitError } from "../errors";
import {
  type AppEnv,
  parseJsonBody,
  rateLimitAddress,
  requireJsonContentType,
} from "../http";
import { logger } from "../logger";
import { generateToken, hashSecret } from "../secrets";
import {
  checkSteamAssertion,
  type OpenIdFields,
  steamLoginUrl,
  steamReturnTo,
} from "../steam-openid";
import {
  pageSecurityHeaders,
  signedInPage,
  signInErrorPage,
} from "./login-page";

const LIMIT_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_STARTS = 30;
const MAX_FAILED_LOGINS = 10;
const MAX_REJECTIONS_PER_LOGIN = 3;
/** An IPv6 /48, the block one site is usually given. */
const NETWORK_PREFIX_GROUPS = 3;

const LINK_EXPIRED =
  "This sign-in link expired or was already used. Start again from Deadlock Mod Manager.";
const NOT_CONFIRMED =
  "Steam could not confirm this sign-in. Start again from Deadlock Mod Manager.";
const NOT_ALLOWED = "This server does not accept your Steam account.";
const STEAM_UNAVAILABLE = "Steam did not answer. Reload this page to retry.";
const TOO_MANY_FAILURES =
  "Too many failed sign-ins from your network. Try again later.";

type SteamVerdict = "confirmed" | "rejected" | "unavailable";

interface AuthRouteOptions {
  db: Database;
  publicUrl: string;
  verifySteamAssertion: (fields: OpenIdFields) => Promise<boolean>;
  resolveClientIp: (c: Context) => string;
  /** False for an account the server refuses outright; it gets no sign-in code. */
  mayUseServer: (steamId: string) => boolean;
  clock: () => number;
}

const bearerToken = (c: Context): string | null =>
  /^Bearer ([\w-]{43})$/i.exec(c.req.header("authorization") ?? "")?.[1] ??
  null;

/** Resolves `Authorization: Bearer <token>` to its Steam ID and slides the token's expiry. */
export const createTokenResolver =
  (db: Database, clock: () => number) =>
  async (c: Context): Promise<string | null> => {
    const token = bearerToken(c);
    return token === null ? null : touchToken(db, hashSecret(token), clock());
  };

const secretMatchesChallenge = (secret: string, challenge: string): boolean =>
  timingSafeEqual(
    Buffer.from(hashSecret(secret), "hex"),
    Buffer.from(challenge, "hex"),
  );

const openIdFields = (query: Record<string, string>): OpenIdFields =>
  Object.fromEntries(
    Object.entries(query).filter(([key]) => key.startsWith("openid.")),
  );

const askSteam = async (
  verify: AuthRouteOptions["verifySteamAssertion"],
  fields: OpenIdFields,
): Promise<SteamVerdict> => {
  try {
    return (await verify(fields)) ? "confirmed" : "rejected";
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    logger.withError(error).warn("Steam OpenID verification unavailable");
    return "unavailable";
  }
};

export const createAuthRoutes = ({
  db,
  publicUrl,
  verifySteamAssertion,
  resolveClientIp,
  mayUseServer,
  clock,
}: AuthRouteOptions) => {
  const loginStarts = createAttemptLimiter(MAX_LOGIN_STARTS, LIMIT_WINDOW_MS);
  const failedLogins = createAttemptLimiter(MAX_FAILED_LOGINS, LIMIT_WINDOW_MS);
  const rejectedLogins = createAttemptLimiter(
    MAX_REJECTIONS_PER_LOGIN,
    LOGIN_TTL_MS,
  );
  const clientKey = (c: Context) =>
    `ip:${rateLimitAddress(resolveClientIp(c))}`;
  const clientKeys = (c: Context) => [clientKey(c)];

  return new Hono<AppEnv>()
    .use(pageSecurityHeaders, requireJsonContentType)
    .post("/login/start", async (c) => {
      const now = clock();
      const key = clientKey(c);
      const networkKey = `ip:${rateLimitAddress(resolveClientIp(c), NETWORK_PREFIX_GROUPS)}`;
      const keys = [key];
      if (loginStarts.isBlocked(keys, now)) {
        throw new RateLimitError("Too many sign-in attempts, try again later");
      }
      loginStarts.record(keys, now);

      const { challenge } = await parseJsonBody(c, startLoginInputSchema);
      const state = generateToken();
      if (
        !insertPendingLogin(
          db,
          state,
          challenge,
          { clientKey: key, networkKey },
          now,
        )
      ) {
        throw new RateLimitError(
          "Too many sign-ins in progress, try again later",
        );
      }
      return c.json({
        url: `${publicUrl}/auth/steam/begin?${new URLSearchParams({ state })}`,
      });
    })
    .get("/steam/begin", (c) => {
      const state = syncGeneratedTokenSchema.safeParse(c.req.query("state"));
      if (!state.success || !isAwaitingSteam(db, state.data, clock())) {
        return signInErrorPage(c, 400, LINK_EXPIRED);
      }
      return c.redirect(steamLoginUrl(publicUrl, state.data), 302);
    })
    .get("/steam/callback", async (c) => {
      const now = clock();
      const keys = clientKeys(c);
      if (failedLogins.isBlocked(keys, now)) {
        return signInErrorPage(c, 429, TOO_MANY_FAILURES);
      }

      const query = c.req.query();
      const state = syncGeneratedTokenSchema.safeParse(query.state);
      // Any page can send a visitor's browser here with a made-up state, so it is no failure of theirs
      if (!state.success || !isAwaitingSteam(db, state.data, now)) {
        return signInErrorPage(c, 400, LINK_EXPIRED);
      }

      const assertion = checkSteamAssertion(
        query,
        steamReturnTo(publicUrl, state.data),
        now,
      );
      // A failed assertion ends its sign-in instead of counting against the visitor's address: a page can
      // send anyone's browser here with a real state and made-up fields. New states are limited per address at start.
      if (!assertion.ok) {
        logger
          .withMetadata({ reason: assertion.reason })
          .warn("Rejected Steam assertion");
        discardPendingLogin(db, state.data);
        return signInErrorPage(c, 400, NOT_CONFIRMED);
      }

      const verdict = await askSteam(verifySteamAssertion, openIdFields(query));
      if (verdict === "unavailable") {
        return signInErrorPage(c, 502, STEAM_UNAVAILABLE);
      }
      if (verdict === "rejected") {
        logger.warn("Steam did not confirm an assertion");
        // Steam also rejects a replay of the callback, which can race the real one, so a single rejection keeps the sign-in.
        const loginKeys = [`state:${state.data}`];
        rejectedLogins.record(loginKeys, now);
        if (rejectedLogins.isBlocked(loginKeys, now)) {
          discardPendingLogin(db, state.data);
        }
        return signInErrorPage(c, 400, NOT_CONFIRMED);
      }

      if (!mayUseServer(assertion.steamId)) {
        return signInErrorPage(c, 403, NOT_ALLOWED);
      }

      const code = generateToken();
      const codeHash = hashSecret(code);
      if (
        !attachLoginCode(db, state.data, assertion.steamId, codeHash, clock())
      ) {
        return signInErrorPage(c, 400, LINK_EXPIRED);
      }
      return signedInPage(c, publicUrl, code, state.data);
    })
    .post("/login/exchange", async (c) => {
      const now = clock();
      const keys = clientKeys(c);
      if (failedLogins.isBlocked(keys, now)) throw new RateLimitError();

      const { code, secret } = await parseJsonBody(c, exchangeLoginInputSchema);
      const login = redeemLoginCode(db, hashSecret(code), now);
      if (!login || !secretMatchesChallenge(secret, login.challenge)) {
        failedLogins.record(keys, now);
        throw new UnauthorizedError("Sign-in code is invalid or expired");
      }

      const token = generateToken();
      const expiresAt = insertToken(db, hashSecret(token), login.steam_id, now);
      return c.json({
        token,
        steamId: login.steam_id,
        expiresAt: new Date(expiresAt).toISOString(),
      });
    })
    .post("/logout", (c) => {
      const token = bearerToken(c);
      if (token === null) throw new UnauthorizedError();
      deleteToken(db, hashSecret(token));
      return c.body(null, 204);
    });
};
