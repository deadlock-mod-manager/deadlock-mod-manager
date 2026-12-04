import { createApp } from "./app";
import { openDatabase } from "./db/database";
import { parseEnv } from "./env";
import { createClientIpResolver } from "./http";
import { logger } from "./logger";
import { createTokenResolver } from "./routes/auth";
import { stopServer } from "./shutdown";
import { verifyWithSteam } from "./steam-openid";

const env = parseEnv(process.env);
const db = openDatabase(env.DB_PATH);
const allowedSteamIds = new Set(env.ALLOWED_STEAM_IDS);
const clock = () => Date.now();

const app = createApp({
  db,
  publicUrl: env.PUBLIC_URL,
  accessMode: env.ACCESS_MODE,
  allowedSteamIds,
  resolveSteamId: createTokenResolver(db, clock),
  resolveClientIp: createClientIpResolver(env.TRUSTED_PROXY),
  verifySteamAssertion: verifyWithSteam,
  clock,
});

const server = Bun.serve({ port: env.PORT, fetch: app.fetch });

logger
  .withMetadata({
    port: server.port,
    publicUrl: env.PUBLIC_URL,
    accessMode: env.ACCESS_MODE,
    allowedSteamIds: allowedSteamIds.size,
    trustedProxy: env.TRUSTED_PROXY,
  })
  .info("Sync server started");

// Docker sends SIGKILL 10 seconds after SIGTERM, so the database must close before that
const SHUTDOWN_TIMEOUT_MS = 8_000;

const shutdown = async (signal: string) => {
  logger.withMetadata({ signal }).info("Shutting down sync server");
  await stopServer(server, db, SHUTDOWN_TIMEOUT_MS);
  process.exit(0);
};

process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));
