import type { SapphireClient } from "@sapphire/framework";
import * as Sentry from "@sentry/bun";
import { SHUTDOWN_STEP_MS } from "@/config/shutdown";
import { langfuseTracerProvider } from "@/lib/langfuse-tracing";
import { logger } from "@/lib/logger";
import { cronService } from "@/services/cron";

export interface ShutdownHandler {
  stop: () => void;
}

export class ProcessManager {
  private shutdownHandlers: ShutdownHandler[] = [];
  private client: SapphireClient | null = null;
  private shuttingDown = false;
  private exitCode = 0;
  private readonly failure = Promise.withResolvers<void>();

  registerShutdownHandler(handler: ShutdownHandler): void {
    this.shutdownHandlers.push(handler);
  }

  setClient(client: SapphireClient): void {
    this.client = client;
  }

  setupSignalHandlers(): void {
    const shutdown = () => this.shutdown(0);
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  }

  async shutdown(code: 0 | 1): Promise<void> {
    if (code === 1) {
      this.exitCode = 1;
      this.failure.resolve();
    }
    if (this.shuttingDown) {
      return;
    }

    this.shuttingDown = true;
    logger.info("Shutting down gracefully...");
    await Promise.all([
      ...this.shutdownHandlers.map((handler) =>
        this.stop("handler", () => handler.stop()),
      ),
      this.stop("cron", () => cronService.shutdown()),
    ]);
    await this.stop("discord", () => this.client?.destroy());
    await this.stop("langfuse", () => langfuseTracerProvider.forceFlush());
    if (this.exitCode === 1) {
      await this.stop("sentry", () => Sentry.flush(SHUTDOWN_STEP_MS));
    }
    process.exit(this.exitCode);
  }

  private async stop(step: string, run: () => void | Promise<void | boolean>) {
    // Let signals drain in-flight jobs until a rejection makes shutdown fatal.
    const timeout = this.failure.promise.then(() =>
      Bun.sleep(SHUTDOWN_STEP_MS),
    );
    try {
      const result = await Promise.race([run(), timeout.then(() => false)]);
      if (result === false) {
        logger.withMetadata({ step }).warn("Shutdown step timed out");
      }
    } catch (error) {
      logger
        .withMetadata({ step })
        .withError(error)
        .warn("Shutdown step failed");
    }
  }
}
