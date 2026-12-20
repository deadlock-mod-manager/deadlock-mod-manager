import { RuntimeError } from "@deadlock-mods/common";
import { BaseProcessor } from "@deadlock-mods/queue";
import { CronPatterns } from "@deadlock-mods/queue/cron";
import client from "@/lib/discord";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { announceSourceDirectoryEvents } from "@/services/source-directory-announcements";
import type { CronJobData } from "@/types/jobs";

export class SourceDirectoryAnnouncementsProcessor extends BaseProcessor<CronJobData> {
  static #instance: SourceDirectoryAnnouncementsProcessor | null = null;

  static readonly cronPattern = CronPatterns.EVERY_MINUTE;

  private constructor() {
    super(logger);
  }

  static get instance() {
    if (!SourceDirectoryAnnouncementsProcessor.#instance) {
      SourceDirectoryAnnouncementsProcessor.#instance =
        new SourceDirectoryAnnouncementsProcessor();
    }
    return SourceDirectoryAnnouncementsProcessor.#instance;
  }

  async process(jobData: CronJobData) {
    if (!client.isReady()) {
      return this.handleSuccess(jobData);
    }

    try {
      await announceSourceDirectoryEvents(
        client,
        env.SOURCE_DIRECTORY_MODERATION_CHANNEL_ID,
      );
      return this.handleSuccess(jobData);
    } catch (error) {
      logger
        .withError(error)
        .error("Source directory announcements job failed");
      return this.handleError(
        new RuntimeError("Source directory announcements failed", error),
      );
    }
  }
}
