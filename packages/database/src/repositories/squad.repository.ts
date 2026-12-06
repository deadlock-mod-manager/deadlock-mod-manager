import { RuntimeError } from "@deadlock-mods/common";
import { and, eq, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Database } from "../client";
import { account, user } from "../schema/auth";
import {
  type SquadProfileRow,
  type StoredLoadout,
  squadFriendRequests,
  squadFriendships,
  squadProfiles,
} from "../schema/squads";

const STEAM_PROVIDER = "steam";

export type SquadPerson = {
  userId: string;
  steamId: string;
  name: string;
  image: string | null;
};

export type SquadFriendRow = SquadPerson & {
  since: Date;
  profile: SquadProfileRow | null;
};

export type SquadRequestRow = SquadPerson & {
  id: string;
  createdAt: Date;
};

/** `targetFull` must look like `sent` to the caller, so it does not reveal the target has an account. */
export type SendFriendRequestResult =
  | "sent"
  | "accepted"
  | "alreadyFriends"
  | "limitReached"
  | "targetFull";

type ProfileFields = Partial<
  Pick<
    SquadProfileRow,
    "displayName" | "mains" | "mainPriorities" | "sharesSkins" | "discoverable"
  >
>;

type StatusFields = Pick<
  SquadProfileRow,
  "inGameAt" | "activity" | "coPlayers" | "coPlayersAt"
>;

export type PublishedLoadout = { revision: number; updatedAt: Date };

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Locks both users in a fixed order, so crossing calls can't deadlock or both pass a check. */
const lockPair = async (
  tx: Transaction,
  firstUserId: string,
  secondUserId: string,
): Promise<void> => {
  await tx
    .select({ id: user.id })
    .from(user)
    .where(inArray(user.id, [firstUserId, secondUserId]))
    .orderBy(user.id)
    .for("update");
};

const friendCounts = async (
  tx: Transaction,
  userIds: string[],
): Promise<Map<string, number>> => {
  const rows = await tx
    .select({
      userId: squadFriendships.userId,
      value: sql<number>`count(*)::int`,
    })
    .from(squadFriendships)
    .where(inArray(squadFriendships.userId, userIds))
    .groupBy(squadFriendships.userId);
  return new Map(rows.map((row) => [row.userId, row.value]));
};

const befriend = async (
  tx: Transaction,
  firstUserId: string,
  secondUserId: string,
  now: Date,
): Promise<void> => {
  await tx
    .insert(squadFriendships)
    .values([
      { userId: firstUserId, friendUserId: secondUserId, createdAt: now },
      { userId: secondUserId, friendUserId: firstUserId, createdAt: now },
    ])
    .onConflictDoNothing();
};

/** Friends, requests and shared state of Squads over the DMM backend, keyed by DMM user and Steam ID. */
export class SquadRepository {
  constructor(private readonly db: Database) {}

  private readonly steamAccount = alias(account, "steam_account");

  async steamIdOf(userId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ steamId: account.accountId })
      .from(account)
      .where(
        and(eq(account.userId, userId), eq(account.providerId, STEAM_PROVIDER)),
      )
      .limit(1);
    return row?.steamId ?? null;
  }

  async findBySteamId(steamId: string): Promise<SquadPerson | null> {
    const [row] = await this.db
      .select({
        userId: user.id,
        steamId: account.accountId,
        name: user.name,
        image: user.image,
      })
      .from(account)
      .innerJoin(user, eq(user.id, account.userId))
      .where(
        and(
          eq(account.providerId, STEAM_PROVIDER),
          eq(account.accountId, steamId),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async findProfile(userId: string): Promise<SquadProfileRow | null> {
    const [row] = await this.db
      .select()
      .from(squadProfiles)
      .where(eq(squadProfiles.userId, userId))
      .limit(1);
    return row ?? null;
  }

  async listFriends(userId: string): Promise<SquadFriendRow[]> {
    const steamAccount = this.steamAccount;
    return await this.db
      .select({
        userId: user.id,
        steamId: steamAccount.accountId,
        name: user.name,
        image: user.image,
        since: squadFriendships.createdAt,
        profile: squadProfiles,
      })
      .from(squadFriendships)
      .innerJoin(user, eq(user.id, squadFriendships.friendUserId))
      .innerJoin(
        steamAccount,
        and(
          eq(steamAccount.userId, user.id),
          eq(steamAccount.providerId, STEAM_PROVIDER),
        ),
      )
      .leftJoin(squadProfiles, eq(squadProfiles.userId, user.id))
      .where(eq(squadFriendships.userId, userId))
      .orderBy(squadFriendships.createdAt);
  }

  async listRequests(
    userId: string,
  ): Promise<{ incoming: SquadRequestRow[]; outgoing: SquadRequestRow[] }> {
    const steamAccount = this.steamAccount;
    const columns = {
      id: squadFriendRequests.id,
      createdAt: squadFriendRequests.createdAt,
      userId: user.id,
      steamId: steamAccount.accountId,
      name: user.name,
      image: user.image,
    };
    const steamJoin = and(
      eq(steamAccount.userId, user.id),
      eq(steamAccount.providerId, STEAM_PROVIDER),
    );
    const [incoming, outgoing] = await Promise.all([
      this.db
        .select(columns)
        .from(squadFriendRequests)
        .innerJoin(user, eq(user.id, squadFriendRequests.fromUserId))
        .innerJoin(steamAccount, steamJoin)
        .where(eq(squadFriendRequests.toUserId, userId))
        .orderBy(squadFriendRequests.createdAt),
      this.db
        .select(columns)
        .from(squadFriendRequests)
        .innerJoin(user, eq(user.id, squadFriendRequests.toUserId))
        .innerJoin(steamAccount, steamJoin)
        .where(eq(squadFriendRequests.fromUserId, userId))
        .orderBy(squadFriendRequests.createdAt),
    ]);
    return { incoming, outgoing };
  }

  /**
   * A request to someone who already asked the sender becomes a friendship at once.
   * `pendingLimit` caps the sender's unanswered requests, `friendLimit` both sides' friends.
   */
  async sendRequest(
    fromUserId: string,
    toUserId: string,
    {
      pendingLimit,
      friendLimit,
    }: { pendingLimit: number; friendLimit: number },
    now: Date,
  ): Promise<SendFriendRequestResult> {
    return await this.db.transaction(async (tx) => {
      await lockPair(tx, fromUserId, toUserId);

      const [friendship] = await tx
        .select({ userId: squadFriendships.userId })
        .from(squadFriendships)
        .where(
          and(
            eq(squadFriendships.userId, fromUserId),
            eq(squadFriendships.friendUserId, toUserId),
          ),
        )
        .limit(1);
      if (friendship) return "alreadyFriends";

      const counts = await friendCounts(tx, [fromUserId, toUserId]);
      const isFull = (id: string) => (counts.get(id) ?? 0) >= friendLimit;
      if (isFull(fromUserId)) return "limitReached";
      if (isFull(toUserId)) return "targetFull";

      const [reverse] = await tx
        .delete(squadFriendRequests)
        .where(
          and(
            eq(squadFriendRequests.fromUserId, toUserId),
            eq(squadFriendRequests.toUserId, fromUserId),
          ),
        )
        .returning({ id: squadFriendRequests.id });
      if (reverse) {
        await befriend(tx, fromUserId, toUserId, now);
        return "accepted";
      }

      const [pending] = await tx
        .select({ value: sql<number>`count(*)::int` })
        .from(squadFriendRequests)
        .where(eq(squadFriendRequests.fromUserId, fromUserId));
      if ((pending?.value ?? 0) >= pendingLimit) return "limitReached";

      await tx
        .insert(squadFriendRequests)
        .values({ fromUserId, toUserId, createdAt: now })
        .onConflictDoNothing();
      return "sent";
    });
  }

  async acceptRequest(
    userId: string,
    requestId: string,
    friendLimit: number,
    now: Date,
  ): Promise<"accepted" | "notFound" | "limitReached"> {
    return await this.db.transaction(async (tx) => {
      const addressed = and(
        eq(squadFriendRequests.id, requestId),
        eq(squadFriendRequests.toUserId, userId),
      );
      const [found] = await tx
        .select({ fromUserId: squadFriendRequests.fromUserId })
        .from(squadFriendRequests)
        .where(addressed);
      if (!found) return "notFound";
      await lockPair(tx, found.fromUserId, userId);
      const [request] = await tx
        .select()
        .from(squadFriendRequests)
        .where(addressed)
        .for("update");
      if (!request) return "notFound";

      const counts = await friendCounts(tx, [request.fromUserId, userId]);
      if ([...counts.values()].some((count) => count >= friendLimit)) {
        return "limitReached";
      }

      await tx
        .delete(squadFriendRequests)
        .where(eq(squadFriendRequests.id, request.id));
      await befriend(tx, userId, request.fromUserId, now);
      return "accepted";
    });
  }

  /** Declines an incoming request or withdraws an outgoing one. */
  async deleteRequest(userId: string, requestId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(squadFriendRequests)
      .where(
        and(
          eq(squadFriendRequests.id, requestId),
          or(
            eq(squadFriendRequests.toUserId, userId),
            eq(squadFriendRequests.fromUserId, userId),
          ),
        ),
      )
      .returning({ id: squadFriendRequests.id });
    return deleted.length > 0;
  }

  async removeFriend(userId: string, friendUserId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(squadFriendships)
      .where(
        or(
          and(
            eq(squadFriendships.userId, userId),
            eq(squadFriendships.friendUserId, friendUserId),
          ),
          and(
            eq(squadFriendships.userId, friendUserId),
            eq(squadFriendships.friendUserId, userId),
          ),
        ),
      )
      .returning({ userId: squadFriendships.userId });
    return deleted.length > 0;
  }

  async updateProfile(userId: string, fields: ProfileFields): Promise<void> {
    await this.db
      .insert(squadProfiles)
      .values({ userId, ...fields })
      .onConflictDoUpdate({ target: squadProfiles.userId, set: fields });
  }

  async setStatus(
    userId: string,
    status: StatusFields,
    now: Date,
  ): Promise<void> {
    const fields = { ...status, lastSeenAt: now };
    await this.db
      .insert(squadProfiles)
      .values({ userId, ...fields })
      .onConflictDoUpdate({ target: squadProfiles.userId, set: fields });
  }

  /**
   * Records the user as seen and returns their profile. Writes at most once per `throttleMs`,
   * so the desktop's polling costs one write a minute, not one per request.
   */
  async touch(
    userId: string,
    now: Date,
    throttleMs: number,
  ): Promise<SquadProfileRow | null> {
    await this.db
      .insert(squadProfiles)
      .values({ userId, lastSeenAt: now })
      .onConflictDoUpdate({
        target: squadProfiles.userId,
        set: { lastSeenAt: now },
        setWhere: or(
          isNull(squadProfiles.lastSeenAt),
          lt(squadProfiles.lastSeenAt, new Date(now.getTime() - throttleMs)),
        ),
      });
    return await this.findProfile(userId);
  }

  /** Replaces the loadout and bumps its revision. */
  async publishLoadout(
    userId: string,
    loadout: StoredLoadout,
    now: Date,
  ): Promise<PublishedLoadout> {
    const [row] = await this.db
      .insert(squadProfiles)
      .values({
        userId,
        loadout,
        loadoutRevision: 1,
        loadoutUpdatedAt: now,
        lastSeenAt: now,
      })
      .onConflictDoUpdate({
        target: squadProfiles.userId,
        set: {
          loadout,
          loadoutRevision: sql`${squadProfiles.loadoutRevision} + 1`,
          loadoutUpdatedAt: now,
          lastSeenAt: now,
        },
      })
      .returning();
    if (!row) throw new RuntimeError("Loadout upsert returned no row");
    return { revision: row.loadoutRevision, updatedAt: now };
  }

  /** The ids among `steamIds` whose owner lets friends find them, other than `userId`. */
  async findDiscoverable(
    userId: string,
    steamIds: readonly string[],
  ): Promise<string[]> {
    const rows = await this.db
      .select({ steamId: account.accountId })
      .from(account)
      .innerJoin(squadProfiles, eq(squadProfiles.userId, account.userId))
      .where(
        and(
          eq(account.providerId, STEAM_PROVIDER),
          inArray(account.accountId, [...steamIds]),
          eq(squadProfiles.discoverable, true),
          ne(account.userId, userId),
        ),
      );
    return rows.map((row) => row.steamId);
  }
}
