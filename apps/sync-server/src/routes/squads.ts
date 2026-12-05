import type { Database } from "bun:sqlite";
import { ForbiddenError, NotFoundError } from "@deadlock-mods/common";
import {
  addSquadPickInputSchema,
  createFriendInvitationsInputSchema,
  createInviteInputSchema,
  createSquadInputSchema,
  joinSquadInputSchema,
  type SquadInvite,
  setPickUsesInputSchema,
  updateSquadMembershipInputSchema,
  updateSquadPickInputSchema,
} from "@deadlock-mods/shared";
import { Hono } from "hono";
import { createAttemptLimiter } from "../attempt-limiter";
import {
  addSquadPick,
  createSquad,
  deleteSquad,
  getSquad,
  insertInvite,
  inviteFriends,
  joinSquad,
  kickMember,
  leaveSquad,
  listSquads,
  removeSquadPick,
  requireOwnership,
  revokeFriendInvitation,
  setPickUses,
  setSharesSkins,
  updateSquadPickNote,
} from "../db/squads";
import { RateLimitError } from "../errors";
import { type AppEnv, parseJsonBody } from "../http";
import { generateInviteCode, hashSecret } from "../secrets";

const HOUR_MS = 60 * 60 * 1000;
const FIRST_INVITE_EXPIRY_HOURS = 24;
const MAX_FAILED_JOINS = 10;
const FAILED_JOIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_PICK_ADDS = 10;
const PICK_ADD_WINDOW_MS = 10 * 60 * 1000;
const MAX_PICK_USE_REPORTS = 30;
const MAX_INVITED_IDS = 40;

const newInvite = (
  publicUrl: string,
  expiresInHours: number,
  maxUses: number | null,
  now: number,
) => {
  const code = generateInviteCode();
  const expiresAt = now + expiresInHours * HOUR_MS;
  const response: SquadInvite = {
    code,
    expiresAt: new Date(expiresAt).toISOString(),
    maxUses,
    link: `${publicUrl}/join/${code}`,
  };
  return {
    response,
    row: { codeHash: hashSecret(code), expiresAt, maxUses },
  };
};

export const createSquadRoutes = (
  db: Database,
  clock: () => number,
  canCreateSquads: (steamId: string) => boolean,
  publicUrl: string,
) => {
  const failedJoins = createAttemptLimiter(
    MAX_FAILED_JOINS,
    FAILED_JOIN_WINDOW_MS,
  );
  const pickAdds = createAttemptLimiter(MAX_PICK_ADDS, PICK_ADD_WINDOW_MS);
  const noteEdits = createAttemptLimiter(MAX_PICK_ADDS, PICK_ADD_WINDOW_MS);
  const pickUses = createAttemptLimiter(
    MAX_PICK_USE_REPORTS,
    PICK_ADD_WINDOW_MS,
  );
  const invitedIds = createAttemptLimiter(MAX_INVITED_IDS, HOUR_MS);
  // An owner dropped from the allow-list keeps the squad but brings no one new into it.
  const requireCanInvite = (steamId: string) => {
    if (!canCreateSquads(steamId)) {
      throw new ForbiddenError(
        "Only accounts listed by this server can invite to a squad",
      );
    }
  };

  return new Hono<AppEnv>()
    .get("/", (c) => c.json(listSquads(db, c.get("steamId"), clock())))
    .post("/", async (c) => {
      const steamId = c.get("steamId");
      if (!canCreateSquads(steamId)) {
        throw new ForbiddenError(
          "Only accounts listed by this server can create squads",
        );
      }
      const { name, durationHours } = await parseJsonBody(
        c,
        createSquadInputSchema,
      );
      const now = clock();
      const invite = newInvite(publicUrl, FIRST_INVITE_EXPIRY_HOURS, null, now);
      const squadId = createSquad(
        db,
        {
          steamId,
          name,
          expiresAt:
            durationHours === null ? null : now + durationHours * HOUR_MS,
        },
        invite.row,
        now,
      );
      return c.json(
        { squad: getSquad(db, steamId, squadId, now), invite: invite.response },
        201,
      );
    })
    .post("/join", async (c) => {
      const steamId = c.get("steamId");
      const now = clock();
      const keys = [`steam:${steamId}`];
      if (failedJoins.isBlocked(keys, now)) throw new RateLimitError();

      const { code } = await parseJsonBody(c, joinSquadInputSchema);
      const squadId = joinSquad(db, steamId, hashSecret(code), now);
      if (squadId === null) {
        failedJoins.record(keys, now);
        throw new NotFoundError("Invite code is invalid or expired");
      }
      return c.json(getSquad(db, steamId, squadId, now));
    })
    .post("/:id/invites", async (c) => {
      requireCanInvite(c.get("steamId"));
      const { expiresInHours, maxUses } = await parseJsonBody(
        c,
        createInviteInputSchema,
      );
      const squadId = c.req.param("id");
      const now = clock();
      const invite = newInvite(publicUrl, expiresInHours, maxUses, now);
      db.transaction(() => {
        requireOwnership(db, squadId, c.get("steamId"), now);
        insertInvite(db, squadId, invite.row, now);
      })();
      return c.json(invite.response, 201);
    })
    .post("/:id/leave", (c) => {
      leaveSquad(
        db,
        c.req.param("id"),
        c.get("steamId"),
        canCreateSquads,
        clock(),
      );
      return c.body(null, 204);
    })
    .delete("/:id", (c) => {
      deleteSquad(db, c.req.param("id"), c.get("steamId"), clock());
      return c.body(null, 204);
    })
    .delete("/:id/members/:steamId", (c) => {
      kickMember(
        db,
        c.req.param("id"),
        c.get("steamId"),
        c.req.param("steamId"),
        clock(),
      );
      return c.body(null, 204);
    })
    .patch("/:id/me", async (c) => {
      const { sharesSkins } = await parseJsonBody(
        c,
        updateSquadMembershipInputSchema,
      );
      setSharesSkins(
        db,
        c.req.param("id"),
        c.get("steamId"),
        sharesSkins,
        clock(),
      );
      return c.body(null, 204);
    })
    .post("/:id/picks", async (c) => {
      const steamId = c.get("steamId");
      const now = clock();
      const keys = [`steam:${steamId}`];
      if (pickAdds.isBlocked(keys, now)) throw new RateLimitError();

      const pick = await parseJsonBody(c, addSquadPickInputSchema);
      const squadId = c.req.param("id");
      if (addSquadPick(db, squadId, steamId, pick, now)) {
        pickAdds.record(keys, now);
      }
      return c.json(getSquad(db, steamId, squadId, now), 201);
    })
    .put("/:id/picks/uses", async (c) => {
      const steamId = c.get("steamId");
      const squadId = c.req.param("id");
      const now = clock();
      const keys = [`steam:${steamId}:${squadId}`];
      if (pickUses.isBlocked(keys, now)) throw new RateLimitError();

      const { enabledRemoteIds } = await parseJsonBody(
        c,
        setPickUsesInputSchema,
      );
      setPickUses(db, squadId, steamId, enabledRemoteIds, now);
      pickUses.record(keys, now);
      return c.body(null, 204);
    })
    .patch("/:id/picks/:remoteId", async (c) => {
      const steamId = c.get("steamId");
      const now = clock();
      const keys = [`steam:${steamId}`];
      if (noteEdits.isBlocked(keys, now)) throw new RateLimitError();

      const input = await parseJsonBody(c, updateSquadPickInputSchema);
      updateSquadPickNote(
        db,
        c.req.param("id"),
        steamId,
        c.req.param("remoteId"),
        input,
        now,
      );
      noteEdits.record(keys, now);
      return c.body(null, 204);
    })
    .delete("/:id/picks/:remoteId", (c) => {
      removeSquadPick(
        db,
        c.req.param("id"),
        c.get("steamId"),
        c.req.param("remoteId"),
        clock(),
      );
      return c.body(null, 204);
    })
    .post("/:id/invitations", async (c) => {
      const steamId = c.get("steamId");
      requireCanInvite(steamId);
      const now = clock();
      const keys = [`steam:${steamId}`];
      const { steamIds } = await parseJsonBody(
        c,
        createFriendInvitationsInputSchema,
      );
      if (invitedIds.isBlocked(keys, now, steamIds.length)) {
        throw new RateLimitError();
      }
      invitedIds.record(keys, now, steamIds.length);
      inviteFriends(db, c.req.param("id"), steamId, steamIds, now);
      return c.body(null, 204);
    })
    .delete("/:id/invitations/:steamId", (c) => {
      revokeFriendInvitation(
        db,
        c.req.param("id"),
        c.get("steamId"),
        c.req.param("steamId"),
        clock(),
      );
      return c.body(null, 204);
    });
};
