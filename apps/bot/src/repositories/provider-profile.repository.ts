import { mapDrizzleError } from "@deadlock-mods/common";
import {
  account,
  and,
  db,
  eq,
  isNull,
  lt,
  ne,
  or,
  providerProfiles,
} from "@deadlock-mods/database";
import { logger as mainLogger } from "@/lib/logger";

const logger = mainLogger
  .child()
  .withContext({ repository: "ProviderProfileRepository" });

const DISCORD = "discord";

export async function findDiscordAccountsToSync(
  limit: number,
  staleBefore: Date,
): Promise<string[]> {
  try {
    const rows = await db
      .select({ accountId: account.accountId })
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
          eq(account.providerId, DISCORD),
          or(
            isNull(providerProfiles.updatedAt),
            lt(providerProfiles.updatedAt, staleBefore),
          ),
        ),
      )
      .limit(limit);
    return rows.map((row) => row.accountId);
  } catch (error) {
    logger.withError(error).error("Failed to find Discord accounts to sync");
    throw mapDrizzleError(error);
  }
}

/** Discord reuses handles after a rename, so any other row holding the username gives it up first. */
export async function saveDiscordProfile(
  accountId: string,
  username: string | null,
): Promise<void> {
  const updatedAt = new Date();

  try {
    await db.transaction(async (tx) => {
      if (username) {
        await tx
          .update(providerProfiles)
          .set({ username: null })
          .where(
            and(
              eq(providerProfiles.providerId, DISCORD),
              eq(providerProfiles.username, username),
              ne(providerProfiles.accountId, accountId),
            ),
          );
      }

      await tx
        .insert(providerProfiles)
        .values({ providerId: DISCORD, accountId, username, updatedAt })
        .onConflictDoUpdate({
          target: [providerProfiles.providerId, providerProfiles.accountId],
          set: { username, updatedAt },
        });
    });
  } catch (error) {
    logger
      .withError(error)
      .withMetadata({ accountId })
      .error("Failed to save Discord profile");
    throw mapDrizzleError(error);
  }
}
