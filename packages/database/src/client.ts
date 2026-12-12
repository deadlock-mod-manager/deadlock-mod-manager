import { ConfigurationError } from "@deadlock-mods/common";
import { createAppLogger } from "@deadlock-mods/logging";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL || "";
if (!connectionString) {
  throw new ConfigurationError("DATABASE_URL environment variable is required");
}

const logger = createAppLogger({ app: "database" });

export const db = drizzle(connectionString, { schema });

// pg emits idle-client errors on the pool; an unhandled "error" event crashes the process.
db.$client.on("error", (error) => {
  logger.withError(error).warn("Idle database connection error");
});

export type Database = typeof db;

export * from "./mod";
export * from "drizzle-orm";
export * from "./repositories";
export * from "./schema";
export * as schema from "./schema";
