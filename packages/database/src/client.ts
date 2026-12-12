import { ConfigurationError } from "@deadlock-mods/common";
import { createAppLogger } from "@deadlock-mods/logging";
import { drizzle } from "drizzle-orm/node-postgres";
import { logIdleConnectionErrors } from "./pool-errors";
import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL || "";
if (!connectionString) {
  throw new ConfigurationError("DATABASE_URL environment variable is required");
}

export const db = drizzle(connectionString, { schema });

logIdleConnectionErrors(db.$client, createAppLogger({ app: "database" }));

export type Database = typeof db;

export * from "./mod";
export * from "drizzle-orm";
export * from "./repositories";
export * from "./schema";
export * as schema from "./schema";
