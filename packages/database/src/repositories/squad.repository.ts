import { RuntimeError } from "@deadlock-mods/common";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  like,
  lt,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Database } from "../client";
import { account, user } from "../schema/auth";
import { providerProfiles } from "../schema/provider-profiles";
import {
  friendModLists,
  type SquadProfileRow,
  type StoredLoadout,
  squadFriendRequests,
  squadFriendships,
  squadProfiles,
} from "../schema/squads";

// Nothing caps how many people can ask one user.
const MAX_LISTED_INCOMING_REQUESTS = 100;
const STEAM_PROVIDER = "steam";
const DISCORD_PROVIDER = "discord";
const steamAccount = alias(account, "steam_account");
const steamJoin = and(
  eq(steamAccount.userId, user.id),
  eq(steamAccount.providerId, STEAM_PROVIDER),
);

/** `steamId` is null until the user links a Steam account. */
export type SquadPerson = {
  userId: string;
  steamId: string | null;
  name: string;
  image: string | null;
};

export type SquadFriendRow = SquadPerson & {
  since: Date;
  profile: SquadProfileRow | null;
};

/** `name` is the account name, `displayName` the name chosen in Squads. */
export type SquadRequestRow = SquadPerson & {
  id: string;
  createdAt: Date;
  displayName: string | null;
};

/** A friend who shares their mods; `remoteIds` is null until their desktop has sent a list. */
export type FriendModListRow = Omit<SquadPerson, "steamId"> & {
  displayName: string | null;
  remoteIds: string[] | null;
};

export type FriendTarget = { userId: string };

export type NameSearchRow = {
  userId: string;
  name: string;
  displayName: string | null;
  image: string | null;
};

export type DiscordIdentity = {
  discordId: string;
  username: string | null;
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
    | "displayName"
    | "mains"
    | "mainPriorities"
    | "sharesSkins"
    | "discoverable"
    | "searchable"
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

const escapeLike = (text: string): string => text.replace(/[\\%_]/g, "\\$&");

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

  async findBySteamId(steamId: string): Promise<FriendTarget | null> {
    return await this.findByAccount(STEAM_PROVIDER, steamId);
  }

  async findByDiscordId(discordId: string): Promise<FriendTarget | null> {
    return await this.findByAccount(DISCORD_PROVIDER, discordId);
  }

  private async findByAccount(
    providerId: string,
    accountId: string,
  ): Promise<FriendTarget | null> {
    const [row] = await this.db
      .select({ userId: account.userId })
      .from(account)
      .where(
        and(
          eq(account.providerId, providerId),
          eq(account.accountId, accountId),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async findByDiscordUsername(username: string): Promise<FriendTarget | null> {
    const [row] = await this.db
      .select({ userId: account.userId })
      .from(providerProfiles)
      .innerJoin(
        account,
        and(
          eq(account.providerId, providerProfiles.providerId),
          eq(account.accountId, providerProfiles.accountId),
        ),
      )
      .where(
        and(
          eq(providerProfiles.providerId, DISCORD_PROVIDER),
          eq(providerProfiles.username, username),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  /** A user id addresses only someone who turned on name search. */
  async findSearchableUser(userId: string): Promise<FriendTarget | null> {
    const [row] = await this.db
      .select({ userId: squadProfiles.userId })
      .from(squadProfiles)
      .where(
        and(
          eq(squadProfiles.userId, userId),
          eq(squadProfiles.searchable, true),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async hasAccountOf(
    userId: string,
    providerIds: readonly string[],
  ): Promise<boolean> {
    const [row] = await this.db
      .select({ id: account.id })
      .from(account)
      .where(
        and(
          eq(account.userId, userId),
          inArray(account.providerId, [...providerIds]),
        ),
      )
      .limit(1);
    return row !== undefined;
  }

  /** Opted-in users other than `userId` whose chosen name starts with `prefix`, ignoring case. */
  async searchByName(
    userId: string,
    prefix: string,
    limit: number,
  ): Promise<NameSearchRow[]> {
    return await this.db
      .select({
        userId: user.id,
        name: user.name,
        displayName: squadProfiles.displayName,
        image: user.image,
      })
      .from(squadProfiles)
      .innerJoin(user, eq(user.id, squadProfiles.userId))
      .where(
        and(
          eq(squadProfiles.searchable, true),
          like(
            sql`lower(${squadProfiles.displayName})`,
            `${escapeLike(prefix.toLowerCase())}%`,
          ),
          ne(squadProfiles.userId, userId),
        ),
      )
      .orderBy(asc(squadProfiles.displayName))
      .limit(limit);
  }

  /** The Discord account friends can add the user by, with its username once the bot has synced it. */
  async findDiscordIdentity(userId: string): Promise<DiscordIdentity | null> {
    const [row] = await this.db
      .select({
        discordId: account.accountId,
        username: providerProfiles.username,
      })
      .from(account)
      .leftJoin(
        providerProfiles,
        and(
          eq(providerProfiles.providerId, account.providerId),
          eq(providerProfiles.accountId, account.accountId),
        ),
      )
      .where(
        and(
          eq(account.userId, userId),
          eq(account.providerId, DISCORD_PROVIDER),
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
      .leftJoin(steamAccount, steamJoin)
      .leftJoin(squadProfiles, eq(squadProfiles.userId, user.id))
      .where(eq(squadFriendships.userId, userId))
      .orderBy(squadFriendships.createdAt);
  }

  async sharesMods(userId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ userId: friendModLists.userId })
      .from(friendModLists)
      .where(eq(friendModLists.userId, userId))
      .limit(1);
    return row !== undefined;
  }

  /** Turning sharing off deletes the list; turning it on again keeps one already there. */
  async setSharesMods(userId: string, sharesMods: boolean): Promise<void> {
    if (sharesMods) {
      await this.db
        .insert(friendModLists)
        .values({ userId })
        .onConflictDoNothing();
      return;
    }
    await this.db
      .delete(friendModLists)
      .where(eq(friendModLists.userId, userId));
  }

  /** Never turns sharing on, so a late publish can't undo turning it off. Returns whether the user shares. */
  async publishMods(
    userId: string,
    remoteIds: string[],
    now: Date,
  ): Promise<boolean> {
    const updated = await this.db
      .update(friendModLists)
      .set({ remoteIds, updatedAt: now })
      .where(eq(friendModLists.userId, userId))
      .returning({ userId: friendModLists.userId });
    return updated.length > 0;
  }

  /** The lists of the user's friends who share their mods. */
  async listFriendMods(userId: string): Promise<FriendModListRow[]> {
    return await this.db
      .select({
        userId: user.id,
        name: user.name,
        displayName: squadProfiles.displayName,
        image: user.image,
        remoteIds: friendModLists.remoteIds,
      })
      .from(squadFriendships)
      .innerJoin(
        friendModLists,
        eq(friendModLists.userId, squadFriendships.friendUserId),
      )
      .innerJoin(user, eq(user.id, squadFriendships.friendUserId))
      .leftJoin(squadProfiles, eq(squadProfiles.userId, user.id))
      .where(eq(squadFriendships.userId, userId))
      .orderBy(squadFriendships.createdAt);
  }

  async listRequests(
    userId: string,
  ): Promise<{ incoming: SquadRequestRow[]; outgoing: SquadRequestRow[] }> {
    const columns = {
      id: squadFriendRequests.id,
      createdAt: squadFriendRequests.createdAt,
      userId: user.id,
      steamId: steamAccount.accountId,
      name: user.name,
      displayName: squadProfiles.displayName,
      image: user.image,
    };
    const [incoming, outgoing] = await Promise.all([
      this.db
        .select(columns)
        .from(squadFriendRequests)
        .innerJoin(user, eq(user.id, squadFriendRequests.fromUserId))
        .leftJoin(steamAccount, steamJoin)
        .leftJoin(squadProfiles, eq(squadProfiles.userId, user.id))
        .where(eq(squadFriendRequests.toUserId, userId))
        .orderBy(desc(squadFriendRequests.createdAt))
        .limit(MAX_LISTED_INCOMING_REQUESTS),
      this.db
        .select(columns)
        .from(squadFriendRequests)
        .innerJoin(user, eq(user.id, squadFriendRequests.toUserId))
        .leftJoin(steamAccount, steamJoin)
        .leftJoin(squadProfiles, eq(squadProfiles.userId, user.id))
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
