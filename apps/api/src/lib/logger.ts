import {
  createAppLogger,
  createLoggerContext,
  createWideEventContext,
  type Logger,
} from "@deadlock-mods/logging";
import { build } from "../version";
import { env } from "./env";

export { createWideEvent, runWithWideEvent } from "@deadlock-mods/logging";

export const loggerContext = createLoggerContext();
export const wideEventContext = createWideEventContext();

export const logger: Logger = createAppLogger({
  app: "api",
  environment: env.NODE_ENV,
  ...build,
  context: loggerContext,
});
