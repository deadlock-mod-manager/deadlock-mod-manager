// oxlint-disable import/no-unassigned-import
import "./instrument";

import { registerProcessHandlers } from "@deadlock-mods/instrumentation";
import { Hono } from "hono";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { ProcessManager } from "@/lib/process-manager";
import healthRouter from "@/routers/health";
import { BotStartupService } from "@/services/bot-startup";
import { HealthService } from "@/services/health";
import client from "./lib/discord";

const app = new Hono();

app.route("/", healthRouter);

const main = async () => {
  registerProcessHandlers(logger);

  logger.info("Starting health check server on port 3001");
  Bun.serve({
    port: 3001,
    fetch: app.fetch,
  });

  if (!env.BOT_ENABLED) {
    logger.info("Bot is disabled");
    return;
  }

  const startupService = new BotStartupService();
  await startupService.initialize(client);

  const healthService = HealthService.getInstance();

  const processManager = new ProcessManager();
  processManager.setClient(client);
  processManager.setupSignalHandlers();

  client.once("clientReady", async () => {
    logger.info(`Logged in as ${client.user?.tag}`);

    try {
      logger.info("Bot is fully initialized and ready");
      healthService.markAsReady();
    } catch (error) {
      logger.withError(error).error("Failed to start services");
    }
  });
};

if (import.meta.main) {
  main().catch((error) => {
    logger.withError(error).error("Error starting the bot");
    process.exit(1);
  });
}
