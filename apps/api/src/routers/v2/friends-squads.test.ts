import { afterAll, beforeAll, describe, expect, it, mock } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  createTestDatabase,
  type TestDatabase,
  testDatabaseUrl,
} from "@deadlock-mods/database/testing";
import {
  DMM_FRIENDS_SQUAD_ID,
  DMM_SQUADS_SYNC_PREFIX,
  FRIEND_ROUTES,
  fillRoute,
  friendRequestsResponseSchema,
  friendsMeResponseSchema,
  friendsResponseSchema,
  type Loadout,
  noContentResponseSchema,
  ownLoadoutSchema,
  type PublishLoadoutInput,
  sendFriendRequestInputSchema,
  sendFriendRequestResponseSchema,
  squadsResponseSchema,
  SYNC_ROUTES,
  successResponseSchema,
  type UpdateProfileInput,
  type UpdateStatusInput,
} from "@deadlock-mods/shared";
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import type { z } from "zod";

const HAZE_SKIN: Loadout = {
  version: "1",
  heroes: [
    {
      heroKey: "hero_haze",
      mods: [{ remoteId: "424242", submissionType: "mod" }],
    },
  ],
};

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
  let testDatabase: TestDatabase;
  let handler: Handler;
  let createPlayer: (withSteam?: boolean) => Promise<Player>;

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
    call(player, "PUT", sync(SYNC_ROUTES.myStatus), noContentResponseSchema, {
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
      fillRoute(FRIEND_ROUTES.acceptRequest, { id: request.id }),
      successResponseSchema,
    );
  };

  beforeAll(async () => {
    if (!testDatabaseUrl)
      throw new Error("An explicit test server is required");
    // Only lets the database package load; its client is replaced below.
    process.env.DATABASE_URL ||= testDatabaseUrl;
    const actual = await import("@deadlock-mods/database");
    testDatabase = await createTestDatabase({
      user: actual.user,
      account: actual.account,
      squadFriendRequests: actual.squadFriendRequests,
      squadFriendships: actual.squadFriendships,
      squadProfiles: actual.squadProfiles,
    });
    const database = testDatabase.db;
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
      checkDistinctLimit: async () => true,
    }));
    const { friendsRouter } = await import("./friends");
    const { squadsSyncRouter } = await import("./squads-sync");
    handler = new OpenAPIHandler({ ...friendsRouter, ...squadsSyncRouter });
  });

  afterAll(async () => {
    await testDatabase?.drop();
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
    const linked = await createPlayer();
    const unlinked = await createPlayer(false);

    expect(
      await call(linked, "GET", FRIEND_ROUTES.me, friendsMeResponseSchema),
    ).toEqual({ steamId: linked.steamId });
    expect(
      await call(unlinked, "GET", FRIEND_ROUTES.me, friendsMeResponseSchema),
    ).toEqual({ steamId: null });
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
    await call(bob, "PUT", sync(SYNC_ROUTES.me), noContentResponseSchema, {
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

    await call(
      bob,
      "PUT",
      sync(SYNC_ROUTES.myStatus),
      noContentResponseSchema,
      { inGame: false },
    );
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
      sync(fillRoute(SYNC_ROUTES.squadMe, { squadId: DMM_FRIENDS_SQUAD_ID })),
      noContentResponseSchema,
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
      fillRoute(FRIEND_ROUTES.friend, { steamId: bob.steamId }),
      successResponseSchema,
    );
    expect(
      (await friendsSquadOf(alice)).members.map((member) => member.steamId),
    ).toEqual([alice.steamId]);
    expect((await friendsOf(bob)).friends).toEqual([]);
  });
});
