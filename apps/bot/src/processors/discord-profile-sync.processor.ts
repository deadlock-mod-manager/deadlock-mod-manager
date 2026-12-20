import { RuntimeError } from "@deadlock-mods/common";
import { BaseProcessor } from "@deadlock-mods/queue";
import { CronPatterns } from "@deadlock-mods/queue/cron";
import { logger } from "@/lib/logger";
import { DiscordProfileSyncService } from "@/services/discord-profile-sync";
import type { CronJobData } from "@/types/jobs";

export class DiscordProfileSyncProcessor extends BaseProcessor<CronJobData> {
  static #instance: DiscordProfileSyncProcessor | null = null;

  static readonly cronPattern = CronPatterns.EVERY_5_MINUTES;

  private constructor() {
    super(logger);
  }

  static get instance() {
    if (!DiscordProfileSyncProcessor.#instance) {
      DiscordProfileSyncProcessor.#instance = new DiscordProfileSyncProcessor();
    }
    return DiscordProfileSyncProcessor.#instance;
  }

  async process(jobData: CronJobData) {
    try {
      await DiscordProfileSyncService.instance.sync();
      return this.handleSuccess(jobData);
    } catch (error) {
      logger.withError(error).error("Discord profile sync job failed");
      return this.handleError(
        error instanceof Error ? error : new RuntimeError(String(error)),
      );
    }
  }
}
