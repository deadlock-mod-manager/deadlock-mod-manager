import type { QueueConfig } from "@/types/queue";

export const queueConfigs: Record<string, QueueConfig> = {
  modFileProcessing: {
    name: "mod-file-processing-queue",
    defaultJobOptions: {
      attempts: 3,
      backoff: {
        type: "exponential",
        delay: 2000,
      },
      removeOnComplete: 100,
      removeOnFail: 50,
    },
  },
  sourceDirectoryArtifact: {
    name: "source-directory-artifact-queue",
    defaultJobOptions: {
      attempts: 3,
      backoff: {
        type: "exponential",
        delay: 2000,
      },
      removeOnComplete: true,
      removeOnFail: true,
    },
  },
  cron: {
    name: "lockdex-cron-queue",
    defaultJobOptions: {
      attempts: 2,
      backoff: {
        type: "exponential",
        delay: 5000,
      },
      removeOnComplete: 50,
      removeOnFail: 25,
    },
  },
};
