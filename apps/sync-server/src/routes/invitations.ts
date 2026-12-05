import type { Database } from "bun:sqlite";
import { Hono } from "hono";
import {
  acceptFriendInvitation,
  declineFriendInvitation,
  getSquad,
  listIncomingInvitations,
} from "../db/squads";
import type { AppEnv } from "../http";

export const createInvitationRoutes = (db: Database, clock: () => number) =>
  new Hono<AppEnv>()
    .get("/", (c) =>
      c.json(listIncomingInvitations(db, c.get("steamId"), clock())),
    )
    .post("/:squadId/accept", (c) => {
      const steamId = c.get("steamId");
      const squadId = c.req.param("squadId");
      const now = clock();
      acceptFriendInvitation(db, squadId, steamId, now);
      return c.json(getSquad(db, steamId, squadId, now));
    })
    .delete("/:squadId", (c) => {
      declineFriendInvitation(
        db,
        c.req.param("squadId"),
        c.get("steamId"),
        clock(),
      );
      return c.body(null, 204);
    });
