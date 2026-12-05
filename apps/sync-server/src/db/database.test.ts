import { Database } from "bun:sqlite";
import { afterEach, expect, it } from "bun:test";
import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate, openDatabase } from "./database";

const dir = join(tmpdir(), `sync-server-${crypto.randomUUID()}`);

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

it("applies migrations once, across reopen and repeated runs", () => {
  const path = join(dir, "nested", "sync.db");
  openDatabase(path).close();

  const db = openDatabase(path);
  migrate(db);
  const versions = db
    .query<{ version: number }, []>("SELECT version FROM schema_migrations")
    .all();
  const foreignKeys = db
    .query<{ foreign_keys: number }, []>("PRAGMA foreign_keys")
    .get();
  db.close();

  expect(versions).toEqual([
    { version: 1 },
    { version: 2 },
    { version: 3 },
    { version: 4 },
    { version: 5 },
    { version: 6 },
    { version: 7 },
    { version: 8 },
    { version: 9 },
    { version: 10 },
    { version: 11 },
    { version: 12 },
    { version: 13 },
  ]);
  expect(foreignKeys?.foreign_keys).toBe(1);
});

it.each([
  ["squad_invites", "squad_invites_expires_at"],
  ["squad_friend_invitations", "squad_friend_invitations_expires_at"],
])("purges expired %s through an index", (table, index) => {
  const db = openDatabase(":memory:");
  const plan = db
    .query<{ detail: string }, [number]>(
      `EXPLAIN QUERY PLAN DELETE FROM ${table} WHERE expires_at <= ?`,
    )
    .all(0);
  db.close();

  expect(plan.map((step) => step.detail).join("\n")).toContain(
    `INDEX ${index}`,
  );
});

it("deletes a member's picks with the membership, and a squad's invitations with the squad", () => {
  const db = openDatabase(":memory:");
  db.run("INSERT INTO users (steam_id, created_at) VALUES ('1', 1), ('2', 1)");
  db.run(
    "INSERT INTO squads (id, name, owner_steam_id, created_at) VALUES ('s', 'S', '1', 1)",
  );
  db.run(
    "INSERT INTO squad_members (squad_id, steam_id, joined_at) VALUES ('s', '1', 1), ('s', '2', 1)",
  );
  db.run(
    "INSERT INTO squad_picks (squad_id, remote_id, added_by, added_at) VALUES ('s', '10', '1', 1), ('s', '20', '2', 1)",
  );
  db.run(
    "INSERT INTO squad_friend_invitations (squad_id, invitee_steam_id, inviter_steam_id, expires_at, created_at) VALUES ('s', '3', '1', 9, 1)",
  );
  const picks = () =>
    db
      .query<{ remote_id: string }, []>("SELECT remote_id FROM squad_picks")
      .all();
  const invitations = () =>
    db
      .query<{ count: number }, []>(
        "SELECT COUNT(*) AS count FROM squad_friend_invitations",
      )
      .get()?.count;

  expect(() =>
    db.run(
      "INSERT INTO squad_picks (squad_id, remote_id, added_by, added_at) VALUES ('s', '30', '3', 1)",
    ),
  ).toThrow();
  db.run("DELETE FROM squad_members WHERE steam_id = '2'");
  expect(picks()).toEqual([{ remote_id: "10" }]);
  expect(invitations()).toBe(1);

  db.run("DELETE FROM squads WHERE id = 's'");
  expect(picks()).toEqual([]);
  expect(invitations()).toBe(0);
  db.close();
});

it("adds the picks and friend invitation tables to a database at version 9", () => {
  const path = join(dir, "legacy.db");
  mkdirSync(dir, { recursive: true });
  const legacy = new Database(path, { create: true, strict: true });
  migrate(legacy);
  legacy.run("DELETE FROM schema_migrations WHERE version >= 10");
  legacy.run("ALTER TABLE users DROP COLUMN discoverable");
  legacy.run("DROP TABLE squad_pick_users");
  legacy.run("DROP TABLE squad_picks");
  legacy.run("DROP TABLE squad_friend_invitations");
  legacy.close();

  const db = openDatabase(path);
  const tables = db
    .query<{ name: string }, []>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('squad_picks', 'squad_friend_invitations') ORDER BY name",
    )
    .all();
  db.close();

  expect(tables).toEqual([
    { name: "squad_friend_invitations" },
    { name: "squad_picks" },
  ]);
});

it("recreates sign-ins in progress with a network key at version 13, and keeps an older image's insert working", () => {
  const path = join(dir, "legacy.db");
  mkdirSync(dir, { recursive: true });
  const legacy = new Database(path, { create: true, strict: true });
  migrate(legacy);
  legacy.run("DELETE FROM schema_migrations WHERE version >= 13");
  legacy.run("DROP INDEX pending_logins_network_key");
  legacy.run("ALTER TABLE pending_logins DROP COLUMN network_key");
  legacy.run(
    "INSERT INTO pending_logins (state, client_key, challenge, expires_at) VALUES ('old', 'ip:a', 'c', 1)",
  );
  legacy.close();

  const db = openDatabase(path);
  db.run(
    "INSERT INTO pending_logins (state, client_key, challenge, expires_at) VALUES ('new', 'ip:a', 'c', 1)",
  );
  const rows = db
    .query<{ state: string; network_key: string }, []>(
      "SELECT state, network_key FROM pending_logins",
    )
    .all();
  db.close();

  expect(rows).toEqual([{ state: "new", network_key: "" }]);
});

it("adds the pick users table to a database at version 10, keeping its picks", () => {
  const path = join(dir, "legacy.db");
  mkdirSync(dir, { recursive: true });
  const legacy = new Database(path, { create: true, strict: true });
  migrate(legacy);
  legacy.run("DELETE FROM schema_migrations WHERE version >= 11");
  legacy.run("ALTER TABLE users DROP COLUMN discoverable");
  legacy.run("DROP TABLE squad_pick_users");
  legacy.run("INSERT INTO users (steam_id, created_at) VALUES ('1', 1)");
  legacy.run(
    "INSERT INTO squads (id, name, owner_steam_id, created_at) VALUES ('s', 'S', '1', 1)",
  );
  legacy.run(
    "INSERT INTO squad_members (squad_id, steam_id, joined_at) VALUES ('s', '1', 1)",
  );
  legacy.run(
    "INSERT INTO squad_picks (squad_id, remote_id, added_by, added_at) VALUES ('s', '10', '1', 1)",
  );
  legacy.close();

  const db = openDatabase(path);
  db.run(
    "INSERT INTO squad_pick_users (squad_id, remote_id, steam_id, updated_at) VALUES ('s', '10', '1', 2)",
  );
  const rows = db
    .query<{ remote_id: string }, []>(
      "SELECT p.remote_id FROM squad_picks p JOIN squad_pick_users u USING (squad_id, remote_id)",
    )
    .all();
  db.close();

  expect(rows).toEqual([{ remote_id: "10" }]);
});

it("turns discoverable on for the users of a database at version 11, and keeps the statements of a version 11 server working", () => {
  const path = join(dir, "legacy.db");
  mkdirSync(dir, { recursive: true });
  const legacy = new Database(path, { create: true, strict: true });
  migrate(legacy);
  legacy.run("DELETE FROM schema_migrations WHERE version >= 12");
  legacy.run("ALTER TABLE users DROP COLUMN discoverable");
  legacy.run("INSERT INTO users (steam_id, created_at) VALUES ('1', 1)");
  legacy.close();

  const db = openDatabase(path);
  db.run(
    "INSERT INTO users (steam_id, created_at) VALUES ('2', 1) ON CONFLICT DO NOTHING",
  );
  db.run("UPDATE users SET display_name = 'Two' WHERE steam_id = '2'");
  const users = db
    .query<{ steam_id: string; discoverable: number }, []>(
      "SELECT steam_id, discoverable FROM users ORDER BY steam_id",
    )
    .all();
  const outOfRange = () =>
    db.run("UPDATE users SET discoverable = 2 WHERE steam_id = '1'");
  expect(outOfRange).toThrow();
  db.close();

  expect(users).toEqual([
    { steam_id: "1", discoverable: 1 },
    { steam_id: "2", discoverable: 1 },
  ]);
});

it("deletes pick users with the pick or the membership, so an image without the table can still remove either", () => {
  const db = openDatabase(":memory:");
  db.run("INSERT INTO users (steam_id, created_at) VALUES ('1', 1), ('2', 1)");
  db.run(
    "INSERT INTO squads (id, name, owner_steam_id, created_at) VALUES ('s', 'S', '1', 1)",
  );
  db.run(
    "INSERT INTO squad_members (squad_id, steam_id, joined_at) VALUES ('s', '1', 1), ('s', '2', 1)",
  );
  db.run(
    "INSERT INTO squad_picks (squad_id, remote_id, added_by, added_at) VALUES ('s', '10', '1', 1), ('s', '20', '1', 1)",
  );
  db.run(
    "INSERT INTO squad_pick_users (squad_id, remote_id, steam_id, updated_at) VALUES ('s', '10', '1', 1), ('s', '10', '2', 1), ('s', '20', '2', 1)",
  );
  const users = () =>
    db
      .query<{ remote_id: string; steam_id: string }, []>(
        "SELECT remote_id, steam_id FROM squad_pick_users ORDER BY remote_id, steam_id",
      )
      .all();

  expect(() =>
    db.run(
      "INSERT INTO squad_pick_users (squad_id, remote_id, steam_id, updated_at) VALUES ('s', '30', '1', 1)",
    ),
  ).toThrow();
  expect(() =>
    db.run(
      "INSERT INTO squad_pick_users (squad_id, remote_id, steam_id, updated_at) VALUES ('s', '20', '3', 1)",
    ),
  ).toThrow();
  db.run("DELETE FROM squad_picks WHERE remote_id = '20'");
  expect(users()).toEqual([
    { remote_id: "10", steam_id: "1" },
    { remote_id: "10", steam_id: "2" },
  ]);
  db.run("DELETE FROM squad_members WHERE steam_id = '2'");
  expect(users()).toEqual([{ remote_id: "10", steam_id: "1" }]);
  db.close();
});

it("adds last_seen_at to users of a database created before it", () => {
  const path = join(dir, "legacy.db");
  mkdirSync(dir, { recursive: true });
  const legacy = new Database(path, { create: true, strict: true });
  migrate(legacy);
  legacy.run("DELETE FROM schema_migrations WHERE version >= 3");
  legacy.run("ALTER TABLE users DROP COLUMN discoverable");
  legacy.run("ALTER TABLE users DROP COLUMN main_priorities");
  legacy.run("ALTER TABLE users DROP COLUMN mains");
  legacy.run("ALTER TABLE users DROP COLUMN activity");
  legacy.run("ALTER TABLE users DROP COLUMN in_game_at");
  legacy.run("ALTER TABLE users DROP COLUMN display_name");
  legacy.run("ALTER TABLE users DROP COLUMN last_seen_at");
  legacy.run("INSERT INTO users (steam_id, created_at) VALUES ('1', 1)");
  legacy.close();

  const db = openDatabase(path);
  const user = db
    .query<{ last_seen_at: number | null }, []>(
      "SELECT last_seen_at FROM users WHERE steam_id = '1'",
    )
    .get();
  db.close();

  expect(user).toEqual({ last_seen_at: null });
});

it("adds display_name to users of a database created before it", () => {
  const path = join(dir, "legacy.db");
  mkdirSync(dir, { recursive: true });
  const legacy = new Database(path, { create: true, strict: true });
  migrate(legacy);
  legacy.run("DELETE FROM schema_migrations WHERE version >= 4");
  legacy.run("ALTER TABLE users DROP COLUMN discoverable");
  legacy.run("ALTER TABLE users DROP COLUMN main_priorities");
  legacy.run("ALTER TABLE users DROP COLUMN mains");
  legacy.run("ALTER TABLE users DROP COLUMN activity");
  legacy.run("ALTER TABLE users DROP COLUMN in_game_at");
  legacy.run("ALTER TABLE users DROP COLUMN display_name");
  legacy.run("INSERT INTO users (steam_id, created_at) VALUES ('1', 1)");
  legacy.close();

  const db = openDatabase(path);
  const user = db
    .query<{ display_name: string | null }, []>(
      "SELECT display_name FROM users WHERE steam_id = '1'",
    )
    .get();
  db.close();

  expect(user).toEqual({ display_name: null });
});

it("adds in_game_at to users of a database created before it", () => {
  const path = join(dir, "legacy.db");
  mkdirSync(dir, { recursive: true });
  const legacy = new Database(path, { create: true, strict: true });
  migrate(legacy);
  legacy.run("DELETE FROM schema_migrations WHERE version >= 5");
  legacy.run("ALTER TABLE users DROP COLUMN discoverable");
  legacy.run("ALTER TABLE users DROP COLUMN main_priorities");
  legacy.run("ALTER TABLE users DROP COLUMN mains");
  legacy.run("ALTER TABLE users DROP COLUMN activity");
  legacy.run("ALTER TABLE users DROP COLUMN in_game_at");
  legacy.run("INSERT INTO users (steam_id, created_at) VALUES ('1', 1)");
  legacy.close();

  const db = openDatabase(path);
  const user = db
    .query<{ in_game_at: number | null }, []>(
      "SELECT in_game_at FROM users WHERE steam_id = '1'",
    )
    .get();
  db.close();

  expect(user).toEqual({ in_game_at: null });
});

it("adds activity to users of a database created before it", () => {
  const path = join(dir, "legacy.db");
  mkdirSync(dir, { recursive: true });
  const legacy = new Database(path, { create: true, strict: true });
  migrate(legacy);
  legacy.run("DELETE FROM schema_migrations WHERE version >= 6");
  legacy.run("ALTER TABLE users DROP COLUMN discoverable");
  legacy.run("ALTER TABLE users DROP COLUMN main_priorities");
  legacy.run("ALTER TABLE users DROP COLUMN mains");
  legacy.run("ALTER TABLE users DROP COLUMN activity");
  legacy.run("INSERT INTO users (steam_id, created_at) VALUES ('1', 1)");
  legacy.close();

  const db = openDatabase(path);
  const user = db
    .query<{ activity: string | null }, []>(
      "SELECT activity FROM users WHERE steam_id = '1'",
    )
    .get();
  db.close();

  expect(user).toEqual({ activity: null });
});

it("adds mains to users of a database created before it", () => {
  const path = join(dir, "legacy.db");
  mkdirSync(dir, { recursive: true });
  const legacy = new Database(path, { create: true, strict: true });
  migrate(legacy);
  legacy.run("DELETE FROM schema_migrations WHERE version >= 7");
  legacy.run("ALTER TABLE users DROP COLUMN discoverable");
  legacy.run("ALTER TABLE users DROP COLUMN main_priorities");
  legacy.run("ALTER TABLE users DROP COLUMN mains");
  legacy.run("INSERT INTO users (steam_id, created_at) VALUES ('1', 1)");
  legacy.close();

  const db = openDatabase(path);
  const user = db
    .query<{ mains: string | null }, []>(
      "SELECT mains FROM users WHERE steam_id = '1'",
    )
    .get();
  db.close();

  expect(user).toEqual({ mains: null });
});

it("adds main_priorities to users of a database created before it", () => {
  const path = join(dir, "legacy.db");
  mkdirSync(dir, { recursive: true });
  const legacy = new Database(path, { create: true, strict: true });
  migrate(legacy);
  legacy.run("DELETE FROM schema_migrations WHERE version >= 8");
  legacy.run("ALTER TABLE users DROP COLUMN discoverable");
  legacy.run("ALTER TABLE users DROP COLUMN main_priorities");
  legacy.run("INSERT INTO users (steam_id, created_at) VALUES ('1', 1)");
  legacy.close();

  const db = openDatabase(path);
  const user = db
    .query<{ main_priorities: string | null }, []>(
      "SELECT main_priorities FROM users WHERE steam_id = '1'",
    )
    .get();
  db.close();

  expect(user).toEqual({ main_priorities: null });
});
