import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { generateId, typeId } from "../extensions/typeid";
import { user } from "./auth";

export const squadFriendRequests = pgTable(
  "squad_friend_request",
  {
    id: typeId("id", "friend_request")
      .primaryKey()
      .$defaultFn(() => generateId("friend_request").toString()),
    fromUserId: text("from_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    toUserId: text("to_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("idx_squad_friend_request_pair").on(
      table.fromUserId,
      table.toUserId,
    ),
    index("idx_squad_friend_request_to").on(table.toUserId),
  ],
);

/** One row per direction, so a user's friends are one indexed lookup. */
export const squadFriendships = pgTable(
  "squad_friendship",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    friendUserId: text("friend_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.friendUserId] }),
    index("idx_squad_friendship_friend").on(table.friendUserId),
  ],
);

/**
 * The mods a user lets friends see. The row exists only while they share, so turning sharing off
 * deletes the list with it; `remoteIds` is null until the desktop has sent one.
 */
export const friendModLists = pgTable("friend_mod_list", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  remoteIds: jsonb("remote_ids").$type<string[]>(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/** The API validates both against the shared schemas when it reads them back. */
export type StoredLoadout = {
  version: "1";
  heroes: {
    heroKey: string;
    mods: {
      remoteId: string;
      submissionType: string;
      selectedFiles?: string[];
      selectedVpks?: { archive: string; path: string }[];
    }[];
  }[];
};
export type StoredActivity = { phase: string; heroKey?: string | null };

/** What a user shares with friends over the DMM backend: profile, loadout and presence. */
export const squadProfiles = pgTable(
  "squad_profile",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    displayName: text("display_name"),
    mains: jsonb("mains").$type<string[]>(),
    mainPriorities: jsonb("main_priorities").$type<Record<string, string>>(),
    sharesSkins: boolean("shares_skins").notNull().default(true),
    discoverable: boolean("discoverable").notNull().default(false),
    /** Opt-in to friend search by `display_name`, separate from `discoverable`. */
    searchable: boolean("searchable").notNull().default(false),
    loadout: jsonb("loadout").$type<StoredLoadout>(),
    loadoutRevision: integer("loadout_revision").notNull().default(0),
    loadoutUpdatedAt: timestamp("loadout_updated_at"),
    lastSeenAt: timestamp("last_seen_at"),
    inGameAt: timestamp("in_game_at"),
    activity: jsonb("activity").$type<StoredActivity>(),
    coPlayers: jsonb("co_players").$type<string[]>(),
    coPlayersAt: timestamp("co_players_at"),
  },
  (table) => [
    index("idx_squad_profile_searchable_name")
      .on(sql`lower(${table.displayName}) text_pattern_ops`)
      .where(sql`${table.searchable}`),
  ],
);

export type SquadProfileRow = typeof squadProfiles.$inferSelect;
