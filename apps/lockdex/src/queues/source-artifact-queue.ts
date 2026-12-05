import { BaseQueue } from "@deadlock-mods/queue";
import { queueConfigs } from "@/config/queues";
import redis from "@/lib/redis";
import type { SourceArtifactJobData } from "@/types/jobs";

export class SourceArtifactQueue extends BaseQueue<SourceArtifactJobData> {
  constructor() {
    super(queueConfigs.sourceDirectoryArtifact.name, redis, {
      ...queueConfigs.sourceDirectoryArtifact.defaultJobOptions,
    });
  }

  /** One job per artifact row, however often the backfill finds it unchecked. */
  async checkArtifacts(artifactIds: string[]) {
    return this.addBulk(
      artifactIds.map((artifactId) => ({
        name: "check-source-artifact",
        data: { artifactId },
        options: { jobId: `source-artifact-${artifactId}` },
      })),
    );
  }
}
