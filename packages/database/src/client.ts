import { createAppLogger } from "@deadlock-mods/logging";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

const logger = createAppLogger({ app: "database" });

export const db = drizzle(process.env.DATABASE_URL ?? "", { schema });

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
