import type { Database } from "bun:sqlite";
import { NotFoundError } from "@deadlock-mods/common";
import { publishLoadoutInputSchema } from "@deadlock-mods/shared";
import { Hono } from "hono";
import { createAttemptLimiter } from "../attempt-limiter";
import {
  findLoadout,
  ownLoadout,
  publishLoadout,
  toOwnLoadout,
} from "../db/loadouts";
import { RateLimitError } from "../errors";
import { type AppEnv, parseJsonBody } from "../http";

/** The manager publishes at most every 5 seconds while skins change, retrying a failure a few times. */
const MAX_PUBLISHES = 60;
const PUBLISH_WINDOW_MS = 10 * 60 * 1000;

export const createLoadoutRoutes = (db: Database, clock: () => number) => {
  const publishes = createAttemptLimiter(MAX_PUBLISHES, PUBLISH_WINDOW_MS);

  return new Hono<AppEnv>()
    .get("/", (c) => {
      const row = findLoadout(db, c.get("steamId"));
      const loadout = row && toOwnLoadout(row);
      if (!loadout) throw new NotFoundError("No loadout published yet");
      return c.json(loadout);
    })
    .put("/", async (c) => {
      const steamId = c.get("steamId");
      const now = clock();
      const keys = [`steam:${steamId}`];
      if (publishes.isBlocked(keys, now)) throw new RateLimitError();
      publishes.record(keys, now);

      const { loadout } = await parseJsonBody(c, publishLoadoutInputSchema);
      const row = publishLoadout(db, steamId, loadout, now);
      return c.json(ownLoadout(row, loadout));
    });
};
