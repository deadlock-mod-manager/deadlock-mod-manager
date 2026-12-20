import { RuntimeError } from "@deadlock-mods/common";
import { BaseProcessor } from "@deadlock-mods/queue";
import { ResultAsync } from "neverthrow";
import {
  createWideEvent,
  logger as mainLogger,
  wideEventContext,
} from "@/lib/logger";
import { SourceDirectoryChecker } from "@/source-directory/checker";
import { sourceDirectoryRepository } from "@/source-directory/repository";
import type { SourceDirectoryCheckJobData } from "@/types/source-directory";

const logger = mainLogger.child().withContext({
  job: "source-directory-check",
});

const checker = new SourceDirectoryChecker(sourceDirectoryRepository);

export class SourceDirectoryCheckProcessor extends BaseProcessor<SourceDirectoryCheckJobData> {
  private static instance: SourceDirectoryCheckProcessor | null = null;

  private constructor() {
    super(logger);
  }

  static getInstance(): SourceDirectoryCheckProcessor {
    if (!SourceDirectoryCheckProcessor.instance) {
      SourceDirectoryCheckProcessor.instance =
        new SourceDirectoryCheckProcessor();
    }
    return SourceDirectoryCheckProcessor.instance;
  }

  async process(jobData: SourceDirectoryCheckJobData) {
    const wide = createWideEvent(logger, "source_directory_check", {
      entryId: jobData.entryId,
    });

    return wideEventContext.run(wide, async () => {
      const checked = await ResultAsync.fromPromise(
        checker.check(jobData.entryId),
        (error) => new RuntimeError("Source directory check failed", error),
      );
      return checked.match(
        (summary) => {
          if (!summary) {
            wide.merge({ outcomeReason: "entry_not_found" });
            wide.emit();
            return this.handleSuccess();
          }
          wide.merge({ ...summary });
          wide.emit();
          return this.handleSuccess(summary);
        },
        (error) => {
          wide.emit("error", error);
          return this.handleError(error);
        },
      );
    });
  }
}
