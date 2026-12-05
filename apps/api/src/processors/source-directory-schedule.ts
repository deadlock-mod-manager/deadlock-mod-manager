import { RuntimeError } from "@deadlock-mods/common";
import { BaseProcessor, type CronJobData } from "@deadlock-mods/queue";
import {
  CronPatterns,
  Intervals,
  toStandardCronPattern,
} from "@deadlock-mods/queue/cron";
import * as Sentry from "@sentry/node";
import { ResultAsync } from "neverthrow";
import { MonitorSlug, SERVER_TIMEZONE } from "@/lib/constants";
import {
  createWideEvent,
  logger as mainLogger,
  wideEventContext,
} from "@/lib/logger";
import { sourceDirectoryCheckQueue } from "@/source-directory/queue";
import { sourceDirectoryRepository } from "@/source-directory/repository";
import { SOURCE_DIRECTORY_CHECK_JOB } from "@/source-directory/constants";

const logger = mainLogger.child().withContext({
  job: "source-directory-schedule",
});

const RECHECK_INTERVAL_MS = 6 * Intervals.HOUR;
// Checks run one at a time and can take two minutes each, so a larger batch
// would only pile up in the queue.
const MAX_SCHEDULED_PER_RUN = 50;
// BullMQ runs jobs without a priority first, so new sources and pings go
// ahead of periodic re-checks.
const RECHECK_PRIORITY = 10;

/**
 * Queues checks for pending entries, including ones the Discord bot inserts
 * directly, and for listed or unhealthy entries due their periodic re-check.
 */
export class SourceDirectoryScheduleProcessor extends BaseProcessor<CronJobData> {
  private static instance: SourceDirectoryScheduleProcessor | null = null;
  static readonly monitorSlug = MonitorSlug.SOURCE_DIRECTORY_SCHEDULE;
  static readonly cronPattern = CronPatterns.EVERY_MINUTE;

  private constructor() {
    super(logger);
  }

  static getInstance(): SourceDirectoryScheduleProcessor {
    if (!SourceDirectoryScheduleProcessor.instance) {
      SourceDirectoryScheduleProcessor.instance =
        new SourceDirectoryScheduleProcessor();
    }
    return SourceDirectoryScheduleProcessor.instance;
  }

  async process(jobData: CronJobData) {
    const checkInId = Sentry.captureCheckIn(
      {
        monitorSlug: SourceDirectoryScheduleProcessor.monitorSlug,
        status: "in_progress",
      },
      {
        schedule: {
          type: "crontab",
          value: toStandardCronPattern(
            SourceDirectoryScheduleProcessor.cronPattern,
          ),
        },
        checkinMargin: 2,
        maxRuntime: 2,
        timezone: SERVER_TIMEZONE,
      },
    );

    const wide = createWideEvent(logger, "source_directory_schedule", {
      checkInId,
      monitorSlug: SourceDirectoryScheduleProcessor.monitorSlug,
    });

    return wideEventContext.run(wide, async () => {
      const scheduled = await ResultAsync.fromPromise(
        sourceDirectoryRepository.findDueForCheck({
          recheckBefore: new Date(Date.now() - RECHECK_INTERVAL_MS),
          limit: MAX_SCHEDULED_PER_RUN,
        }),
        (error) =>
          new RuntimeError(
            "Failed to find source directory entries due for a check",
            error,
          ),
      ).andThen((due) =>
        ResultAsync.fromPromise(
          sourceDirectoryCheckQueue.addBulk(
            due.map(({ id, state }) => ({
              name: SOURCE_DIRECTORY_CHECK_JOB,
              data: { entryId: id },
              options: {
                deduplication: { id },
                priority: state === "pending" ? undefined : RECHECK_PRIORITY,
              },
            })),
          ),
          (error) =>
            new RuntimeError("Failed to queue source directory checks", error),
        ).map(() => due.length),
      );
      return scheduled.match(
        (count) => {
          wide.merge({ scheduled: count });
          wide.emit();
          return this.handleJobSuccess(jobData, checkInId);
        },
        (error) => {
          wide.emit("error", error);
          return this.handleJobError(error, checkInId);
        },
      );
    });
  }

  protected handleJobSuccess(jobData: CronJobData, checkInId: string) {
    Sentry.captureCheckIn({
      checkInId,
      monitorSlug: SourceDirectoryScheduleProcessor.monitorSlug,
      status: "ok",
    });
    return super.handleSuccess(jobData);
  }

  protected handleJobError(error: Error, checkInId: string) {
    Sentry.captureCheckIn({
      checkInId,
      monitorSlug: SourceDirectoryScheduleProcessor.monitorSlug,
      status: "error",
    });
    return super.handleError(error);
  }
}
