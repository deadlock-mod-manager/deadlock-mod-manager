import * as Sentry from "@sentry/core";
import { RuntimeError } from "@deadlock-mods/common";
import type { Logger } from "@deadlock-mods/logging";
import { type Job, UnrecoverableError, Worker } from "bullmq";
import type { Redis } from "ioredis";
import type { BaseJobData } from "../types/jobs";
import {
  type ProcessorResolver,
  resolveProcessorOrThrow,
  toProcessorResolver,
} from "./dispatch";
import type { BaseProcessor } from "./processor";

export class BaseWorker<T extends BaseJobData> {
  protected worker: Worker;
  protected logger: Logger;
  protected resolveProcessor: ProcessorResolver<T>;
  private lastError: Error | null = null;

  constructor(
    queueName: string,
    redis: Redis,
    logger: Logger,
    processor: BaseProcessor<T> | ProcessorResolver<T>,
    concurrency = 1,
    autorun = true,
  ) {
    this.worker = new Worker(queueName, this.processJob.bind(this), {
      connection: redis,
      concurrency,
      autorun,
    });
    this.logger = logger.child().withContext({
      worker: `${queueName}-worker`,
      queue: queueName,
    });
    this.resolveProcessor = toProcessorResolver(processor);

    this.setupEventListeners();
  }

  /**
   * Only for workers constructed with `autorun: false`. `run()` resolves when
   * the worker stops, so it is deliberately not awaited.
   */
  start(): void {
    void this.worker.run().catch((error) => {
      this.lastError =
        error instanceof Error ? error : new RuntimeError(String(error));
      this.logger.withError(error).error("Worker stopped unexpectedly");
    });
  }

  /**
   * BullMQ clears its running flag when the run loop exits for any reason, so
   * this tells a process that is still consuming from one that is only alive.
   */
  isRunning(): boolean {
    return this.worker.isRunning();
  }

  getLastError(): Error | null {
    return this.lastError;
  }

  private processJob(job: Job<T>) {
    // Database and Redis spans need a parent, and nothing else opens one per
    // job. Jobs run concurrently, so each also gets its own isolation scope.
    return Sentry.withIsolationScope(() =>
      Sentry.startSpan(
        { name: `${this.worker.name} ${job.name}`, op: "queue.process" },
        () => this.runJob(job),
      ),
    );
  }

  private async runJob(job: Job<T>) {
    this.logger.info(`Processing job ${job.id} of type ${job.name}`);

    try {
      const processor = resolveProcessorOrThrow(
        this.resolveProcessor,
        job.name,
        this.worker.name,
      );
      const result = await processor.process(job.data);

      if (!result.success) {
        const message = result.error || "Processing failed";
        throw result.retryable === false
          ? new UnrecoverableError(message)
          : new RuntimeError(message);
      }

      return result.data;
    } catch (error) {
      this.logger.withError(error).error(`Job ${job.id} failed`);
      throw error;
    }
  }

  private setupEventListeners() {
    this.worker.on("completed", (job) => {
      this.logger.info(`Job ${job.id} completed successfully`);
    });

    this.worker.on("failed", (job, err) => {
      this.logger.withError(err).error(`Job ${job?.id} failed: ${err.message}`);
    });

    this.worker.on("error", (err) => {
      this.logger.withError(err).error("Worker error");
    });
  }

  async close() {
    await this.worker.close();
  }
}
