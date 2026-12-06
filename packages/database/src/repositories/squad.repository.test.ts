import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { randomUUID } from "node:crypto";
import { account, user } from "../schema/auth";
import {
  squadFriendRequests,
  squadFriendships,
  squadProfiles,
} from "../schema/squads";
import {
  createTestDatabase,
  type TestDatabase,
  testDatabaseUrl,
} from "../testing";
import { SquadRepository } from "./squad.repository";

const LIMITS = { pendingLimit: 2, friendLimit: 2 };
const NOW = new Date("2026-12-03T12:00:00.000Z");

describe.skipIf(!testDatabaseUrl)("squad friends", () => {
  let testDatabase: TestDatabase;
  let squads: SquadRepository;
  let steamCounter = 0;

  const createPlayer = async (withSteam = true) => {
    const [created] = await testDatabase.db
      .insert(user)
      .values({
        name: `Player ${steamCounter}`,
        email: `player${randomUUID()}@example.com`,
        emailVerified: true,
      })
      .returning();
    if (!created) throw new Error("Test user was not created");
    steamCounter += 1;
    const steamId = `7656119${String(steamCounter).padStart(10, "0")}`;
    if (withSteam) {
      await testDatabase.db.insert(account).values({
        accountId: steamId,
        providerId: "steam",
        userId: created.id,
      });
    }
    return { userId: created.id, steamId };
  };

  beforeAll(async () => {
    testDatabase = await createTestDatabase({
      user,
      account,
      squadFriendRequests,
      squadFriendships,
      squadProfiles,
    });
    squads = new SquadRepository(testDatabase.db);
  });

  afterAll(async () => {
    await testDatabase?.drop();
  });

  it("makes a friendship once both sides asked, in either direction", async () => {
    const alice = await createPlayer();
    const bob = await createPlayer();

    expect(
      await squads.sendRequest(alice.userId, bob.userId, LIMITS, NOW),
    ).toBe("sent");
    expect(
      (await squads.listRequests(bob.userId)).incoming.map((r) => r.steamId),
    ).toEqual([alice.steamId]);
    expect(
      await squads.sendRequest(bob.userId, alice.userId, LIMITS, NOW),
    ).toBe("accepted");

    expect(
      (await squads.listFriends(alice.userId)).map((f) => f.steamId),
    ).toEqual([bob.steamId]);
    expect(
      (await squads.listFriends(bob.userId)).map((f) => f.steamId),
    ).toEqual([alice.steamId]);
    expect((await squads.listRequests(bob.userId)).incoming).toEqual([]);
    expect(
      await squads.sendRequest(alice.userId, bob.userId, LIMITS, NOW),
    ).toBe("alreadyFriends");
  });

  it("accepts only a request addressed to the caller", async () => {
    const alice = await createPlayer();
    const bob = await createPlayer();
    const mallory = await createPlayer();
    await squads.sendRequest(alice.userId, bob.userId, LIMITS, NOW);
    const [request] = (await squads.listRequests(bob.userId)).incoming;
    if (!request) throw new Error("Request was not created");

    expect(await squads.acceptRequest(mallory.userId, request.id, 2, NOW)).toBe(
      "notFound",
    );
    expect(await squads.acceptRequest(alice.userId, request.id, 2, NOW)).toBe(
      "notFound",
    );
    expect(await squads.acceptRequest(bob.userId, request.id, 2, NOW)).toBe(
      "accepted",
    );
    expect(await squads.listFriends(mallory.userId)).toEqual([]);
  });

  it("stops at the pending and friend limits, telling a full target apart", async () => {
    const sender = await createPlayer();
    const targets = await Promise.all([
      createPlayer(),
      createPlayer(),
      createPlayer(),
    ]);
    const [first, second, third] = targets;
    if (!first || !second || !third) throw new Error("Players missing");

    expect(
      await squads.sendRequest(sender.userId, first.userId, LIMITS, NOW),
    ).toBe("sent");
    expect(
      await squads.sendRequest(sender.userId, second.userId, LIMITS, NOW),
    ).toBe("sent");
    expect(
      await squads.sendRequest(sender.userId, third.userId, LIMITS, NOW),
    ).toBe("limitReached");

    await squads.sendRequest(first.userId, sender.userId, LIMITS, NOW);
    await squads.sendRequest(second.userId, sender.userId, LIMITS, NOW);
    expect(await squads.listFriends(sender.userId)).toHaveLength(2);
    expect(
      await squads.sendRequest(third.userId, sender.userId, LIMITS, NOW),
    ).toBe("targetFull");
    expect((await squads.listRequests(sender.userId)).incoming).toEqual([]);
  });

  it("keeps the friend limit when two requests are accepted at once", async () => {
    const receiver = await createPlayer();
    const [friend, first, second] = await Promise.all([
      createPlayer(),
      createPlayer(),
      createPlayer(),
    ]);
    if (!friend || !first || !second) throw new Error("Players missing");
    await squads.sendRequest(friend.userId, receiver.userId, LIMITS, NOW);
    await squads.sendRequest(receiver.userId, friend.userId, LIMITS, NOW);
    await squads.sendRequest(first.userId, receiver.userId, LIMITS, NOW);
    await squads.sendRequest(second.userId, receiver.userId, LIMITS, NOW);
    const { incoming } = await squads.listRequests(receiver.userId);

    const results = await Promise.all(
      incoming.map((request) =>
        squads.acceptRequest(
          receiver.userId,
          request.id,
          LIMITS.friendLimit,
          NOW,
        ),
      ),
    );

    expect(results.toSorted()).toEqual(["accepted", "limitReached"]);
    expect(await squads.listFriends(receiver.userId)).toHaveLength(2);
  });

  it("removes a friendship for both sides", async () => {
    const alice = await createPlayer();
    const bob = await createPlayer();
    await squads.sendRequest(alice.userId, bob.userId, LIMITS, NOW);
    await squads.sendRequest(bob.userId, alice.userId, LIMITS, NOW);

    expect(await squads.removeFriend(bob.userId, alice.userId)).toBe(true);
    expect(await squads.listFriends(alice.userId)).toEqual([]);
    expect(await squads.listFriends(bob.userId)).toEqual([]);
  });

  it("leaves friends without a linked Steam account out of the list", async () => {
    const alice = await createPlayer();
    const unlinked = await createPlayer(false);
    await squads.sendRequest(alice.userId, unlinked.userId, LIMITS, NOW);
    await squads.sendRequest(unlinked.userId, alice.userId, LIMITS, NOW);

    expect(await squads.listFriends(alice.userId)).toEqual([]);
  });

  it("bumps the loadout revision on every publish", async () => {
    const alice = await createPlayer();
    const loadout = { version: "1" as const, heroes: [] };

    expect(
      (await squads.publishLoadout(alice.userId, loadout, NOW)).revision,
    ).toBe(1);
    expect(
      (await squads.publishLoadout(alice.userId, loadout, NOW)).revision,
    ).toBe(2);
  });
});
