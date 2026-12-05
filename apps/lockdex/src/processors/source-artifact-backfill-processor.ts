import { RuntimeError } from "@deadlock-mods/common";
import { db, SourceDirectoryRepository } from "@deadlock-mods/database";
import { BaseProcessor } from "@deadlock-mods/queue";
import {
  INTERRUPTED_ARTIFACT_GRACE_MS,
  MAX_INTERRUPTED_ARTIFACT_CHECKS,
} from "@/lib/constants";
import { logger } from "@/lib/logger";
import { sourceArtifactQueue } from "@/services/queue";
import type { SourceArtifactBackfillJobData } from "@/types/jobs";

const BATCH_SIZE = 100;

/**
 * The API records each new artifact digest of a checked directory source;
 * this queues the ones Lockdex has not downloaded yet.
 */
class SourceArtifactBackfillProcessor extends BaseProcessor<SourceArtifactBackfillJobData> {
  private static instance: SourceArtifactBackfillProcessor | null = null;
  private readonly repository = new SourceDirectoryRepository(db);

  private constructor() {
    super(logger);
  }

  static getInstance(): SourceArtifactBackfillProcessor {
    if (!SourceArtifactBackfillProcessor.instance) {
      SourceArtifactBackfillProcessor.instance =
        new SourceArtifactBackfillProcessor();
    }
    return SourceArtifactBackfillProcessor.instance;
  }

  async process(_jobData: SourceArtifactBackfillJobData) {
    try {
      const retired = await this.repository.retireInterruptedArtifacts(
        MAX_INTERRUPTED_ARTIFACT_CHECKS,
        INTERRUPTED_ARTIFACT_GRACE_MS,
      );
      if (retired > 0) {
        this.logger
          .withMetadata({ retired })
          .warn("Gave up on source artifacts that kept interrupting Lockdex");
      }
      // Already queued artifacts come back too; their job ids make re-adding a no-op
      const artifacts =
        await this.repository.findUncheckedArtifacts(BATCH_SIZE);
      await sourceArtifactQueue.checkArtifacts(artifacts.map(({ id }) => id));
      if (artifacts.length > 0) {
        this.logger
          .withMetadata({ scheduled: artifacts.length })
          .info("Scheduled unchecked source directory artifacts");
      }
      return this.handleSuccess({ scheduled: artifacts.length });
    } catch (error) {
      this.logger.withError(error).error("Source artifact backfill failed");
      return this.handleError(
        error instanceof Error ? error : new RuntimeError(String(error)),
      );
    }
  }
}

export const sourceArtifactBackfillProcessor =
  SourceArtifactBackfillProcessor.getInstance();
