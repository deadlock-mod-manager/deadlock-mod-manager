import {
  createAppLogger,
  createLoggerContext,
  createWideEventContext,
  type Logger,
} from "@deadlock-mods/logging";
import { build } from "../version";
import { env } from "./env";

export const loggerContext = createLoggerContext();
export const wideEventContext = createWideEventContext();

export const logger: Logger = createAppLogger({
  app: "auth",
  environment: env.NODE_ENV,
  ...build,
  context: loggerContext,
});
