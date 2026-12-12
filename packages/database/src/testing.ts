import { randomUUID } from "node:crypto";
import { ConfigurationError } from "@deadlock-mods/common";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { drizzle } from "drizzle-orm/node-postgres";
import type { AnyPgTable } from "drizzle-orm/pg-core";
import { Client, Pool } from "pg";
import type { Database } from "./client";
import * as schema from "./schema";

/** The test server tests may create databases on; never `DATABASE_URL`. */
export const testDatabaseUrl = process.env.MIGRATION_TEST_DATABASE_URL;

// CI runs a Postgres server for these tests; without the URL they would all skip and pass.
if (process.env.CI === "true" && !testDatabaseUrl) {
  throw new ConfigurationError("MIGRATION_TEST_DATABASE_URL is required in CI");
}

export type TestDatabase = {
  db: Database;
  pool: Pool;
  drop: () => Promise<void>;
};

/**
 * Creates a fresh database on the test server holding only `tables`, keyed by export name
 * as drizzle-kit expects. Call `drop` when the suite ends.
 */
export const createTestDatabase = async (
  tables: Record<string, AnyPgTable>,
): Promise<TestDatabase> => {
  if (!testDatabaseUrl) {
    throw new ConfigurationError(
      "MIGRATION_TEST_DATABASE_URL is required to create a test database",
    );
  }
  const name = `test_${randomUUID().replaceAll("-", "")}`;
  const admin = new Client({ connectionString: testDatabaseUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${name}"`);
  const url = new URL(testDatabaseUrl);
  url.pathname = `/${name}`;
  const pool = new Pool({ connectionString: url.toString() });
  const drop = async () => {
    await pool.end();
    await admin.query(`DROP DATABASE "${name}"`);
    await admin.end();
  };
  try {
    const statements = await generateMigration(
      generateDrizzleJson({}),
      generateDrizzleJson(tables),
    );
    for (const statement of statements) {
      await pool.query(statement);
    }
  } catch (error) {
    await drop();
    throw error;
  }
  return { db: drizzle(pool, { schema }), pool, drop };
};
