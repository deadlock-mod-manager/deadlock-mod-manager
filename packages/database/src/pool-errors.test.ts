import { describe, expect, it } from "bun:test";
import { createMockLogger } from "@deadlock-mods/logging";
import { Client } from "pg";
import { logIdleConnectionErrors } from "./pool-errors";
import { createTestDatabase, testDatabaseUrl } from "./testing";

describe.skipIf(!testDatabaseUrl)("idle connection errors", () => {
  it("keep the process running when Postgres closes an idle connection", async () => {
    const { pool, drop } = await createTestDatabase({});
    const admin = new Client({ connectionString: testDatabaseUrl });
    try {
      logIdleConnectionErrors(pool, createMockLogger());
      const { rows } = await pool.query<{ pid: number }>(
        "select pg_backend_pid() as pid",
      );
      const pid = rows[0]?.pid;
      expect(pid).toBeNumber();
      const removed = new Promise((resolve) => pool.once("remove", resolve));
      await admin.connect();
      await admin.query("select pg_terminate_backend($1)", [pid]);
      await removed;

      const next = await pool.query<{ ok: number }>("select 1 as ok");
      expect(next.rows[0]?.ok).toBe(1);
    } finally {
      await admin.end();
      await drop();
    }
  });
});
