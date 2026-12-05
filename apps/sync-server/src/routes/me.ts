import type { Database } from "bun:sqlite";
import {
  type OwnProfile,
  updateProfileInputSchema,
  updateStatusInputSchema,
} from "@deadlock-mods/shared";
import { Hono } from "hono";
import { createAttemptLimiter } from "../attempt-limiter";
import { isDiscoverable, setInGame, updateProfile } from "../db/squads";
import { RateLimitError } from "../errors";
import { type AppEnv, parseJsonBody } from "../http";

const MAX_PROFILE_UPDATES = 20;
const PROFILE_UPDATE_WINDOW_MS = 10 * 60 * 1000;
const MAX_STATUS_UPDATES = 12;
const STATUS_UPDATE_WINDOW_MS = 60 * 1000;

export const createMeRoutes = (db: Database, clock: () => number) => {
  const profileUpdates = createAttemptLimiter(
    MAX_PROFILE_UPDATES,
    PROFILE_UPDATE_WINDOW_MS,
  );

  const visibilityUpdates = createAttemptLimiter(
    MAX_PROFILE_UPDATES,
    PROFILE_UPDATE_WINDOW_MS,
  );

  const statusUpdates = createAttemptLimiter(
    MAX_STATUS_UPDATES,
    STATUS_UPDATE_WINDOW_MS,
  );

  return new Hono<AppEnv>()
    .get("/", (c) => {
      const profile: OwnProfile = {
        discoverable: isDiscoverable(db, c.get("steamId")),
      };
      return c.json(profile);
    })
    .put("/", async (c) => {
      const steamId = c.get("steamId");
      const input = await parseJsonBody(c, updateProfileInputSchema);
      const now = clock();
      const keys = [`steam:${steamId}`];
      // Renames and the app's own mains updates must not lock a user out of hiding.
      const limiter =
        input.displayName === undefined &&
        input.mains === undefined &&
        input.mainPriorities === undefined
          ? visibilityUpdates
          : profileUpdates;
      if (limiter.isBlocked(keys, now)) throw new RateLimitError();
      limiter.record(keys, now);

      updateProfile(db, steamId, input);
      return c.body(null, 204);
    })
    .put("/status", async (c) => {
      const steamId = c.get("steamId");
      const now = clock();
      const keys = [`steam:${steamId}`];
      if (statusUpdates.isBlocked(keys, now)) throw new RateLimitError();
      statusUpdates.record(keys, now);

      const status = await parseJsonBody(c, updateStatusInputSchema);
      setInGame(db, steamId, status, now);
      return c.body(null, 204);
    });
};
