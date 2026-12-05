import type { Database } from "bun:sqlite";
import { ForbiddenError } from "@deadlock-mods/common";
import {
  type LookupUsersResponse,
  lookupUsersInputSchema,
  MAX_USER_LOOKUP_IDS,
  USER_LOOKUP_WINDOW_MS,
} from "@deadlock-mods/shared";
import { type Context, Hono } from "hono";
import { createAttemptLimiter } from "../attempt-limiter";
import { findSquadUsers } from "../db/squads";
import { RateLimitError } from "../errors";
import { type AppEnv, parseJsonBody, rateLimitAddress } from "../http";

const MAX_LOOKUPS = 20;
/** Room for a few accounts behind one address; caps one person signing in with many. */
const MAX_LOOKED_UP_IDS_PER_ADDRESS = 5 * MAX_USER_LOOKUP_IDS;

export const createUserRoutes = (
  db: Database,
  clock: () => number,
  resolveClientIp: (c: Context) => string,
  isFullyAdmitted: (steamId: string) => boolean,
  mayUseServer: (steamId: string) => boolean,
) => {
  const lookups = createAttemptLimiter(MAX_LOOKUPS, USER_LOOKUP_WINDOW_MS);
  const lookedUpIds = createAttemptLimiter(
    MAX_USER_LOOKUP_IDS,
    USER_LOOKUP_WINDOW_MS,
  );
  const addressIds = createAttemptLimiter(
    MAX_LOOKED_UP_IDS_PER_ADDRESS,
    USER_LOOKUP_WINDOW_MS,
  );

  return new Hono<AppEnv>().post("/lookup", async (c) => {
    const steamId = c.get("steamId");
    if (!isFullyAdmitted(steamId)) {
      throw new ForbiddenError(
        "Only accounts listed by this server can look up friends",
      );
    }
    const { steamIds } = await parseJsonBody(c, lookupUsersInputSchema);
    const now = clock();
    const keys = [`steam:${steamId}`];
    const address = [`ip:${rateLimitAddress(resolveClientIp(c))}`];
    if (
      lookups.isBlocked(keys, now) ||
      lookedUpIds.isBlocked(keys, now, steamIds.length) ||
      addressIds.isBlocked(address, now, steamIds.length)
    ) {
      throw new RateLimitError("Too many lookups, try again later");
    }
    lookups.record(keys, now);
    lookedUpIds.record(keys, now, steamIds.length);
    addressIds.record(address, now, steamIds.length);

    const response: LookupUsersResponse = {
      squadUsers: findSquadUsers(db, steamId, steamIds).filter(mayUseServer),
    };
    return c.json(response);
  });
};
