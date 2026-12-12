import * as Sentry from "@sentry/node";
import { logger } from "./lib/logger";

// Services copy the parent context into child loggers during module initialization.
Sentry.setTag("role", "worker");
logger.withContext({ role: "worker" });
