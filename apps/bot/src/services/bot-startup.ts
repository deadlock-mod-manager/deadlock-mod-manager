import type { SapphireClient } from "@sapphire/framework";
import { featureFlagDefinitions } from "@/config/feature-flags";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { DiscordProfileSyncProcessor } from "@/processors/discord-profile-sync.processor";
import { DocumentationSyncProcessor } from "@/processors/documentation-sync.processor";
import { ForumCleanupProcessor } from "@/processors/forum-cleanup.processor";
import { NightlyTestersSyncProcessor } from "@/processors/nightly-testers-sync.processor";
import { SourceDirectoryAnnouncementsProcessor } from "@/processors/source-directory-announcements.processor";
import { cronService } from "@/services/cron";
import { FeatureFlagsService } from "@/services/feature-flags";
import { PatternSyncService } from "@/services/pattern-sync";

export class BotStartupService {
  async initialize(client: SapphireClient): Promise<void> {
    if (env.AI_SUPPORT_ENABLED) {
      await this.bootstrapFeatureFlags();
      await this.initializePatternSync();
    } else {
      logger.info("AI support is disabled");
    }
    await this.setupCronJobs();
    await this.loginToDiscord(client);
  }

  private async bootstrapFeatureFlags(): Promise<void> {
    logger.info("Registering feature flags");
    const bootstrapResult = await FeatureFlagsService.instance.bootstrap(
      featureFlagDefinitions,
    );

    if (bootstrapResult.isErr()) {
      logger
        .withError(bootstrapResult.error)
        .error("Failed to bootstrap feature flags");
    } else {
      logger
        .withMetadata({ successCount: bootstrapResult.value })
        .info("Feature flags bootstrapped successfully");
    }
  }

  private async initializePatternSync(): Promise<void> {
    logger.info("Syncing triage patterns");
    const patternSync = new PatternSyncService();
    await patternSync.syncPeriodically(6);
  }

  private async setupCronJobs(): Promise<void> {
    logger.info("Defining documentation sync cron job");
    await cronService.defineJob({
      name: DocumentationSyncProcessor.name,
      pattern: DocumentationSyncProcessor.cronPattern,
      processor: DocumentationSyncProcessor.instance,
      enabled: env.AI_SUPPORT_ENABLED,
    });

    logger.info("Defining nightly testers sync cron job");
    await cronService.defineJob({
      name: NightlyTestersSyncProcessor.name,
      pattern: NightlyTestersSyncProcessor.cronPattern,
      processor: NightlyTestersSyncProcessor.instance,
      enabled: env.AI_SUPPORT_ENABLED,
    });

    logger.info("Defining forum cleanup cron job");
    await cronService.defineJob({
      name: ForumCleanupProcessor.name,
      pattern: ForumCleanupProcessor.cronPattern,
      processor: ForumCleanupProcessor.instance,
    });

    logger.info("Defining source directory announcements cron job");
    await cronService.defineJob({
      name: SourceDirectoryAnnouncementsProcessor.name,
      pattern: SourceDirectoryAnnouncementsProcessor.cronPattern,
      processor: SourceDirectoryAnnouncementsProcessor.instance,
    });

    logger.info("Defining Discord profile sync cron job");
    await cronService.defineJob({
      name: DiscordProfileSyncProcessor.name,
      pattern: DiscordProfileSyncProcessor.cronPattern,
      processor: DiscordProfileSyncProcessor.instance,
      jobOptions: { attempts: 1 },
    });

    if (!env.AI_SUPPORT_ENABLED) {
      await cronService.disableJob(DocumentationSyncProcessor.name);
      await cronService.disableJob(NightlyTestersSyncProcessor.name);
    }

    cronService.start();
  }

  private async loginToDiscord(client: SapphireClient): Promise<void> {
    await client.login(env.BOT_TOKEN);
  }
}
