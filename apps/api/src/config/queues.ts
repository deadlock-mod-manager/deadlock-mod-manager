import type { QueueConfig } from "@deadlock-mods/queue";

export const queueConfigs: Record<string, QueueConfig> = {
  cron: {
    name: "api-cron-queue",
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
  sourceDirectoryCheck: {
    name: "source-directory-check-queue",
    defaultJobOptions: {
      attempts: 2,
      backoff: {
        type: "exponential",
        delay: 30_000,
      },
      removeOnComplete: 100,
      removeOnFail: 100,
    },
  },
};
