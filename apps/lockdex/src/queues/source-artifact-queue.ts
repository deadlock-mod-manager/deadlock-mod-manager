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

  /**
   * One job per artifact row while it waits or runs. Finished jobs are removed,
   * so the row alone decides whether the backfill queues it again.
   */
  async checkArtifacts(artifactIds: string[]) {
    return this.addBulk(
      artifactIds.map((artifactId) => ({
        name: "check-source-artifact",
        data: { artifactId },
        options: {
          jobId: `source-artifact-${artifactId}`,
          removeOnComplete: true,
          removeOnFail: true,
        },
      })),
    );
  }

  /** Includes a job whose worker died until BullMQ marks it stalled. */
  async activeArtifactIds(): Promise<string[]> {
    const jobs = await this.getQueue().getActive();
    return jobs.map((job) => job.data.artifactId);
  }
}
