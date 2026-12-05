import { BaseQueue } from "@deadlock-mods/queue";
import { queueConfigs } from "@/config/queues";
import { redis } from "@/lib/redis";
import { SOURCE_DIRECTORY_CHECK_JOB } from "@/source-directory/constants";
import type { SourceDirectoryCheckJobData } from "@/types/source-directory";

export const sourceDirectoryCheckQueue =
  new BaseQueue<SourceDirectoryCheckJobData>(
    queueConfigs.sourceDirectoryCheck.name,
    redis,
    queueConfigs.sourceDirectoryCheck.defaultJobOptions,
  );

/** At most one queued or running check per entry; later requests join it. */
export const enqueueSourceDirectoryCheck = async (
  entryId: string,
): Promise<void> => {
  await sourceDirectoryCheckQueue.add(
    SOURCE_DIRECTORY_CHECK_JOB,
    { entryId },
    { deduplication: { id: entryId } },
  );
};
