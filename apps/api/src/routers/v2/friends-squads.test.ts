import { afterAll, beforeAll, describe, expect, it, mock } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  DMM_FRIENDS_SQUAD_ID,
  DMM_SQUADS_SYNC_PREFIX,
  FRIEND_ROUTES,
  friendRequestsResponseSchema,
  friendsMeResponseSchema,
  friendsResponseSchema,
  type Loadout,
  ownLoadoutSchema,
  type PublishLoadoutInput,
  sendFriendRequestInputSchema,
  sendFriendRequestResponseSchema,
  squadsResponseSchema,
  SYNC_ROUTES,
  type UpdateProfileInput,
  type UpdateStatusInput,
} from "@deadlock-mods/shared";
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client, Pool } from "pg";
import { z } from "zod";

const testDatabaseUrl = process.env.MIGRATION_TEST_DATABASE_URL;

const HAZE_SKIN: Loadout = {
  version: "1",
  heroes: [
    {
      heroKey: "hero_haze",
      mods: [{ remoteId: "424242", submissionType: "mod" }],
    },
  ],
};

const noContent = z.null();
const successSchema = z.object({ success: z.boolean() });

type Player = { userId: string; steamId: string; name: string };
type RequestBody =
  | z.infer<typeof sendFriendRequestInputSchema>
  | UpdateStatusInput
  | UpdateProfileInput
  | PublishLoadoutInput
  | { sharesSkins: boolean };

const sync = (path: string) => `${DMM_SQUADS_SYNC_PREFIX}${path}`;
type Handler = OpenAPIHandler<{
  session: { user: { id: string; sub: string; name: string } } | null;
  clientIp: string;
}>;

// Drives the friends and Squads routes over HTTP, the way the desktop calls them,
// on a fresh database of the explicitly supplied test server, never DATABASE_URL.
describe.skipIf(!testDatabaseUrl)("Squads over the DMM API", () => {
  const databaseName = `squads_api_test_${randomUUID().replaceAll("-", "")}`;
  const admin = new Client({ connectionString: testDatabaseUrl });
  let pool: Pool;
  let handler: Handler;
  let createPlayer: (withSteam?: boolean) => Promise<Player>;
  let databaseCreated = false;

  const call = async <T>(
    player: Player,
    method: string,
    path: string,
    schema: z.ZodType<T>,
    body?: RequestBody,
  ): Promise<T> => {
    const response = await send(player, method, path, body);
    expect(response.status).toBe(200);
    const text = await response.text();
    return schema.parse(text === "" ? null : JSON.parse(text));
  };

  const send = async (
    player: Player,
    method: string,
    path: string,
    body?: RequestBody,
  ): Promise<Response> => {
    const request = new Request(`http://api.test/api${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const result = await handler.handle(request, {
      prefix: "/api",
      context: {
        session: {
          user: { id: player.userId, sub: player.userId, name: player.name },
        },
        clientIp: "127.0.0.1",
      },
    });
    if (!result.matched) throw new Error(`No route for ${method} ${path}`);
    return result.response;
  };

  const friendsOf = (player: Player) =>
    call(player, "GET", FRIEND_ROUTES.friends, friendsResponseSchema);
  const friendsSquadOf = async (player: Player) => {
    const squads = await call(
      player,
      "GET",
      sync(SYNC_ROUTES.squads),
      squadsResponseSchema,
    );
    expect(squads.map((squad) => squad.id)).toEqual([DMM_FRIENDS_SQUAD_ID]);
    const [squad] = squads;
    if (!squad) throw new Error("The friends squad is missing");
    return squad;
  };
  const reportMatch = (player: Player, teammates: readonly Player[]) =>
    call(player, "PUT", sync(SYNC_ROUTES.myStatus), noContent, {
      inGame: true,
      activity: { phase: "match", heroKey: "hero_haze" },
      coPlayers: teammates.map((teammate) => teammate.steamId),
    });
  const befriend = async (from: Player, to: Player) => {
    await call(
      from,
      "POST",
      FRIEND_ROUTES.requests,
      sendFriendRequestResponseSchema,
      { steamId: to.steamId },
    );
    const { incoming } = await call(
      to,
      "GET",
      FRIEND_ROUTES.requests,
      friendRequestsResponseSchema,
    );
    const request = incoming.find((entry) => entry.steamId === from.steamId);
    if (!request) throw new Error("The friend request did not arrive");
    await call(
      to,
      "POST",
      `${FRIEND_ROUTES.requests}/${request.id}/accept`,
      successSchema,
    );
  };

  beforeAll(async () => {
    if (!testDatabaseUrl)
      throw new Error("An explicit test server is required");
    await admin.connect();
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    databaseCreated = true;
    const url = new URL(testDatabaseUrl);
    url.pathname = `/${databaseName}`;
    // Only lets the database package load; its client is replaced below.
    process.env.DATABASE_URL ||= testDatabaseUrl;
    pool = new Pool({ connectionString: url.toString() });

    const actual = await import("@deadlock-mods/database");
    const database = drizzle(pool, { schema: actual.schema });
    for (const statement of await generateMigration(
      generateDrizzleJson({}),
      generateDrizzleJson({
        user: actual.user,
        account: actual.account,
        squadFriendRequests: actual.squadFriendRequests,
        squadFriendships: actual.squadFriendships,
        squadProfiles: actual.squadProfiles,
      }),
    )) {
      await pool.query(statement);
    }
    let playerCount = 0;
    createPlayer = async (withSteam = true) => {
      playerCount += 1;
      const name = `Player ${playerCount}`;
      const steamId = `7656119${String(playerCount).padStart(10, "0")}`;
      const [created] = await database
        .insert(actual.user)
        .values({
          name,
          email: `${randomUUID()}@example.com`,
          emailVerified: true,
        })
        .returning();
      if (!created) throw new Error("Test user was not created");
      if (withSteam) {
        await database.insert(actual.account).values({
          accountId: steamId,
          providerId: "steam",
          userId: created.id,
        });
      }
      return { userId: created.id, steamId, name };
    };

    mock.module("@deadlock-mods/database", () => ({ ...actual, db: database }));
    mock.module("../../lib/rate-limiter", () => ({
      checkRateLimit: async () => ({
        allowed: true,
        remaining: 1,
        resetSeconds: 1,
        retryAfterSeconds: 0,
      }),
    }));
    const { friendsRouter } = await import("./friends");
    const { squadsSyncRouter } = await import("./squads-sync");
    handler = new OpenAPIHandler({ ...friendsRouter, ...squadsSyncRouter });
  });

  afterAll(async () => {
    await pool?.end();
    if (databaseCreated) {
      await admin.query(`DROP DATABASE "${databaseName}"`);
    }
    await admin.end();
  });

  it("makes friends through a request the other side accepts", async () => {
    const alice = await createPlayer();
    const bob = await createPlayer();

    expect(
      await call(alice, "GET", FRIEND_ROUTES.me, friendsMeResponseSchema),
    ).toEqual({ steamId: alice.steamId });
    expect(
      await call(
        alice,
        "POST",
        FRIEND_ROUTES.requests,
        sendFriendRequestResponseSchema,
        { steamId: bob.steamId },
      ),
    ).toEqual({ result: "sent" });

    const aliceRequests = await call(
      alice,
      "GET",
      FRIEND_ROUTES.requests,
      friendRequestsResponseSchema,
    );
    expect(aliceRequests.outgoing.map((request) => request.steamId)).toEqual([
      bob.steamId,
    ]);
    const { incoming } = await call(
      bob,
      "GET",
      FRIEND_ROUTES.requests,
      friendRequestsResponseSchema,
    );
    expect(incoming.map((request) => [request.steamId, request.name])).toEqual([
      [alice.steamId, alice.name],
    ]);
    const [request] = incoming;
    if (!request) throw new Error("The friend request did not arrive");
    await call(
      bob,
      "POST",
      `${FRIEND_ROUTES.requests}/${request.id}/accept`,
      successSchema,
    );

    expect((await friendsOf(alice)).friends.map((f) => f.steamId)).toEqual([
      bob.steamId,
    ]);
    expect((await friendsOf(bob)).friends.map((f) => f.steamId)).toEqual([
      alice.steamId,
    ]);
    const after = await call(
      bob,
      "GET",
      FRIEND_ROUTES.requests,
      friendRequestsResponseSchema,
    );
    expect(after).toEqual({ incoming: [], outgoing: [] });
  });

  it("answers a request to a Steam ID without DMM as if it were sent", async () => {
    const alice = await createPlayer();
    const stranger = await createPlayer(false);

    expect(
      await call(
        alice,
        "POST",
        FRIEND_ROUTES.requests,
        sendFriendRequestResponseSchema,
        { steamId: stranger.steamId },
      ),
    ).toEqual({ result: "sent" });
    expect(
      (
        await call(
          alice,
          "GET",
          FRIEND_ROUTES.requests,
          friendRequestsResponseSchema,
        )
      ).outgoing,
    ).toEqual([]);
  });

  it("refuses Squads to a DMM account without a linked Steam account", async () => {
    const unlinked = await createPlayer(false);

    expect((await send(unlinked, "GET", sync(SYNC_ROUTES.squads))).status).toBe(
      403,
    );
    expect(await friendsOf(unlinked)).toEqual({ steamId: null, friends: [] });
  });

  it("marks a friend as playing with you only when both report the other", async () => {
    const alice = await createPlayer();
    const bob = await createPlayer();
    const carol = await createPlayer();
    await befriend(alice, bob);
    await befriend(alice, carol);
    await call(bob, "PUT", sync(SYNC_ROUTES.loadout), ownLoadoutSchema, {
      loadout: HAZE_SKIN,
    });
    await call(bob, "PUT", sync(SYNC_ROUTES.me), noContent, {
      mains: ["hero_haze"],
    });

    const before = await friendsSquadOf(alice);
    expect(before.members.map((member) => member.steamId)).toEqual([
      alice.steamId,
      bob.steamId,
      carol.steamId,
    ]);
    const bobBefore = before.members.find((m) => m.steamId === bob.steamId);
    expect(bobBefore?.loadout?.loadout).toEqual(HAZE_SKIN);
    expect(bobBefore?.mains).toEqual(["hero_haze"]);
    expect(bobBefore?.playingWithMe).toBe(false);

    // Carol claims Alice as a teammate; Alice never reports her.
    await reportMatch(carol, [alice]);
    await reportMatch(alice, [bob]);
    const oneSided = await friendsSquadOf(alice);
    expect(
      oneSided.members.map((member) => [member.steamId, member.playingWithMe]),
    ).toEqual([
      [alice.steamId, undefined],
      [bob.steamId, false],
      [carol.steamId, false],
    ]);

    await reportMatch(bob, [alice]);
    const together = await friendsSquadOf(alice);
    const bobTogether = together.members.find((m) => m.steamId === bob.steamId);
    expect(bobTogether?.playingWithMe).toBe(true);
    expect(bobTogether?.inGame).toBe(true);
    expect(bobTogether?.activity).toEqual({
      phase: "match",
      heroKey: "hero_haze",
    });
    expect(
      (await friendsOf(bob)).friends.map((f) => [f.steamId, f.playingWithMe]),
    ).toEqual([[alice.steamId, true]]);

    await call(bob, "PUT", sync(SYNC_ROUTES.myStatus), noContent, {
      inGame: false,
    });
    const afterMatch = await friendsSquadOf(alice);
    expect(
      afterMatch.members.find((m) => m.steamId === bob.steamId)?.playingWithMe,
    ).toBe(false);
  });

  it("stops sharing a friend's skins once they turn sharing off or are removed", async () => {
    const alice = await createPlayer();
    const bob = await createPlayer();
    await befriend(bob, alice);
    await call(bob, "PUT", sync(SYNC_ROUTES.loadout), ownLoadoutSchema, {
      loadout: HAZE_SKIN,
    });

    await call(
      bob,
      "PATCH",
      sync(`${SYNC_ROUTES.squads}/${DMM_FRIENDS_SQUAD_ID}/me`),
      noContent,
      { sharesSkins: false },
    );
    const hidden = (await friendsSquadOf(alice)).members.find(
      (m) => m.steamId === bob.steamId,
    );
    expect(hidden?.sharesSkins).toBe(false);
    expect(hidden?.loadout).toBeNull();

    await call(
      alice,
      "DELETE",
      `${FRIEND_ROUTES.friends}/${bob.steamId}`,
      successSchema,
    );
    expect(
      (await friendsSquadOf(alice)).members.map((member) => member.steamId),
    ).toEqual([alice.steamId]);
    expect((await friendsOf(bob)).friends).toEqual([]);
  });
});
