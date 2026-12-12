import { createAppLogger, createLoggerContext } from "@deadlock-mods/logging";
import { version } from "../version";
import { env } from "./env";

export const loggerContext = createLoggerContext();

export const logger = createAppLogger({
  app: "lockdex",
  environment: env.NODE_ENV,
  version,
  context: loggerContext,
});
