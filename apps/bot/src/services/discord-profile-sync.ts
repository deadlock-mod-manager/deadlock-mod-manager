import { Intervals } from "@deadlock-mods/queue/cron";
import { DiscordAPIError } from "@discordjs/rest";
import { RESTJSONErrorCodes, Routes } from "discord.js";
import { rest } from "@/lib/discord";
import { discordUsername } from "@/lib/discord-profile";
import { logger as mainLogger } from "@/lib/logger";
import {
  findDiscordAccountsToSync,
  saveDiscordProfile,
} from "@/repositories/provider-profile.repository";
import { type DiscordUser, discordUserSchema } from "@/types/discord-profile";

const logger = mainLogger.child().withContext({
  service: "discord-profile-sync",
});

const BATCH_SIZE = 500;
const STALE_AFTER_MS = 7 * Intervals.DAY;
const MAX_FAILURES_IN_A_ROW = 10;

type SyncOutcome = "updated" | "unknown" | "failed";

async function fetchDiscordUser(
  accountId: string,
): Promise<DiscordUser | null> {
  try {
    return discordUserSchema.parse(await rest.get(Routes.user(accountId)));
  } catch (error) {
    if (
      error instanceof DiscordAPIError &&
      error.code === RESTJSONErrorCodes.UnknownUser
    ) {
      return null;
    }
    throw error;
  }
}

async function syncAccount(accountId: string): Promise<SyncOutcome> {
  try {
    const user = await fetchDiscordUser(accountId);
    await saveDiscordProfile(accountId, user ? discordUsername(user) : null);
    return user ? "updated" : "unknown";
  } catch (error) {
    logger
      .withError(error)
      .withMetadata({ accountId })
      .warn("Skipping Discord profile sync for account");
    return "failed";
  }
}

export class DiscordProfileSyncService {
  static #instance: DiscordProfileSyncService | null = null;
  #running = false;
  #idleUntil = 0;

  static get instance() {
    if (!DiscordProfileSyncService.#instance) {
      DiscordProfileSyncService.#instance = new DiscordProfileSyncService();
    }
    return DiscordProfileSyncService.#instance;
  }

  async sync(): Promise<void> {
    if (Date.now() < this.#idleUntil) return;
    if (this.#running) {
      logger.info("Previous Discord profile sync still running, skipping");
      return;
    }

    this.#running = true;
    try {
      const accounts = await findDiscordAccountsToSync(
        BATCH_SIZE,
        new Date(Date.now() - STALE_AFTER_MS),
      );

      const counts = {
        updated: 0,
        unknown: 0,
        failed: 0,
      } satisfies Record<SyncOutcome, number>;
      let failuresInARow = 0;
      for (const accountId of accounts) {
        const outcome = await syncAccount(accountId);
        counts[outcome]++;
        failuresInARow = outcome === "failed" ? failuresInARow + 1 : 0;
        if (failuresInARow === MAX_FAILURES_IN_A_ROW) {
          logger.warn("Stopping Discord profile sync after repeated failures");
          break;
        }
      }
      // A short batch means every account is fresh, and learning that scans all of them.
      if (accounts.length < BATCH_SIZE) {
        this.#idleUntil = Date.now() + Intervals.HOUR;
      }

      logger
        .withMetadata({ accounts: accounts.length, ...counts })
        .info("Discord profile sync finished");
    } finally {
      this.#running = false;
    }
  }
}
