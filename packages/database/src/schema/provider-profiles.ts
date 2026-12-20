import {
  foreignKey,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { account } from "./auth";

/**
 * Provider profile fields Better Auth does not keep, refreshed in the background from the provider.
 * A row lives only as long as its linked `account`. Discord usernames are lowercase.
 */
export const providerProfiles = pgTable(
  "provider_profile",
  {
    providerId: text("provider_id").notNull(),
    accountId: text("account_id").notNull(),
    username: text("username"),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.providerId, table.accountId] }),
    foreignKey({
      name: "provider_profile_account_fk",
      columns: [table.providerId, table.accountId],
      foreignColumns: [account.providerId, account.accountId],
    }).onDelete("cascade"),
    uniqueIndex("idx_provider_profile_username").on(
      table.providerId,
      table.username,
    ),
  ],
);
