import { Database, SQLiteError } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { logger } from "../logger";

/** Append-only: a shipped migration never changes, its index + 1 is its version. */
const migrations: readonly string[] = [
  `
  CREATE TABLE users (
    steam_id TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE squads (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    owner_steam_id TEXT NOT NULL REFERENCES users(steam_id),
    expires_at INTEGER,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX squads_expires_at ON squads(expires_at) WHERE expires_at IS NOT NULL;

  CREATE TABLE squad_members (
    squad_id TEXT NOT NULL REFERENCES squads(id) ON DELETE CASCADE,
    steam_id TEXT NOT NULL REFERENCES users(steam_id) ON DELETE CASCADE,
    shares_skins INTEGER NOT NULL DEFAULT 1,
    joined_at INTEGER NOT NULL,
    PRIMARY KEY (squad_id, steam_id)
  ) STRICT;
  CREATE INDEX squad_members_steam_id ON squad_members(steam_id);

  CREATE TABLE squad_invites (
    code_hash TEXT NOT NULL UNIQUE,
    squad_id TEXT NOT NULL REFERENCES squads(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    max_uses INTEGER,
    uses INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX squad_invites_squad_id ON squad_invites(squad_id);

  CREATE TABLE loadouts (
    steam_id TEXT PRIMARY KEY REFERENCES users(steam_id) ON DELETE CASCADE,
    loadout TEXT NOT NULL,
    revision INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;
  `,
  `
  CREATE TABLE pending_logins (
    state TEXT PRIMARY KEY,
    challenge TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    steam_id TEXT,
    code_hash TEXT UNIQUE,
    CHECK ((steam_id IS NULL) = (code_hash IS NULL))
  ) STRICT;

  CREATE TABLE tokens (
    token_hash TEXT PRIMARY KEY,
    steam_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX tokens_steam_id ON tokens(steam_id);
  `,
  "ALTER TABLE users ADD COLUMN last_seen_at INTEGER;",
  "ALTER TABLE users ADD COLUMN display_name TEXT;",
  "ALTER TABLE users ADD COLUMN in_game_at INTEGER;",
  "ALTER TABLE users ADD COLUMN activity TEXT;",
  "ALTER TABLE users ADD COLUMN mains TEXT;",
  "ALTER TABLE users ADD COLUMN main_priorities TEXT;",
  // Sign-ins in progress are short-lived, so recreating their table only restarts those
  `
  CREATE INDEX IF NOT EXISTS squad_invites_expires_at ON squad_invites(expires_at);
  DELETE FROM squad_invites WHERE uses >= max_uses;

  DROP TABLE IF EXISTS pending_logins;
  CREATE TABLE pending_logins (
    state TEXT PRIMARY KEY,
    client_key TEXT NOT NULL,
    challenge TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    steam_id TEXT,
    code_hash TEXT UNIQUE,
    CHECK ((steam_id IS NULL) = (code_hash IS NULL))
  ) STRICT;
  CREATE INDEX pending_logins_client_key ON pending_logins(client_key);

  CREATE TABLE IF NOT EXISTS write_probe (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    written_at INTEGER NOT NULL
  ) STRICT;
  `,
  `
  CREATE TABLE IF NOT EXISTS squad_picks (
    squad_id TEXT NOT NULL,
    remote_id TEXT NOT NULL,
    added_by TEXT NOT NULL,
    note TEXT,
    added_at INTEGER NOT NULL,
    PRIMARY KEY (squad_id, remote_id),
    FOREIGN KEY (squad_id, added_by) REFERENCES squad_members(squad_id, steam_id) ON DELETE CASCADE
  ) STRICT;
  CREATE INDEX IF NOT EXISTS squad_picks_added_by ON squad_picks(squad_id, added_by);

  CREATE TABLE IF NOT EXISTS squad_friend_invitations (
    squad_id TEXT NOT NULL REFERENCES squads(id) ON DELETE CASCADE,
    invitee_steam_id TEXT NOT NULL,
    inviter_steam_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    declined_at INTEGER,
    revoked_at INTEGER,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (squad_id, invitee_steam_id)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS squad_friend_invitations_invitee ON squad_friend_invitations(invitee_steam_id);
  CREATE INDEX IF NOT EXISTS squad_friend_invitations_expires_at ON squad_friend_invitations(expires_at);
  `,
  `
  CREATE TABLE IF NOT EXISTS squad_pick_users (
    squad_id TEXT NOT NULL,
    remote_id TEXT NOT NULL,
    steam_id TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (squad_id, remote_id, steam_id),
    FOREIGN KEY (squad_id, remote_id) REFERENCES squad_picks(squad_id, remote_id) ON DELETE CASCADE,
    FOREIGN KEY (squad_id, steam_id) REFERENCES squad_members(squad_id, steam_id) ON DELETE CASCADE
  ) STRICT;
  CREATE INDEX IF NOT EXISTS squad_pick_users_member ON squad_pick_users(squad_id, steam_id);
  `,
  "ALTER TABLE users ADD COLUMN discoverable INTEGER NOT NULL DEFAULT 1 CHECK (discoverable IN (0, 1));",
  // Recreated like in version 9: only sign-ins in progress are lost. `network_key` keeps a default for an older image.
  `
  DROP TABLE IF EXISTS pending_logins;
  CREATE TABLE pending_logins (
    state TEXT PRIMARY KEY,
    client_key TEXT NOT NULL,
    network_key TEXT NOT NULL DEFAULT '',
    challenge TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    steam_id TEXT,
    code_hash TEXT UNIQUE,
    CHECK ((steam_id IS NULL) = (code_hash IS NULL))
  ) STRICT;
  CREATE INDEX pending_logins_client_key ON pending_logins(client_key);
  CREATE INDEX pending_logins_network_key ON pending_logins(network_key);
  `,
];

export const migrate = (db: Database): void => {
  db.transaction(() => {
    db.run(
      "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL) STRICT",
    );
    const applied =
      db
        .query<{ version: number | null }, []>(
          "SELECT MAX(version) AS version FROM schema_migrations",
        )
        .get()?.version ?? 0;
    for (const [index, sql] of migrations.entries()) {
      const version = index + 1;
      if (version <= applied) continue;
      db.run(sql);
      db.run(
        "INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)",
        [version, Date.now()],
      );
    }
  })();
};

const WRITE_FAILURE_WARNING_INTERVAL_MS = 60_000;
let lastWriteFailureWarningAt = Number.NEGATIVE_INFINITY;

/** Runs a write the request can do without, so a full or read-only disk leaves reads working. */
export const tolerateWriteFailure = (write: () => void, now: number): void => {
  try {
    write();
  } catch (error) {
    if (!(error instanceof SQLiteError)) throw error;
    if (now - lastWriteFailureWarningAt < WRITE_FAILURE_WARNING_INTERVAL_MS) {
      return;
    }
    lastWriteFailureWarningAt = now;
    logger
      .withError(error)
      .warn("Skipped a database write, serving reads only");
  }
};

/** False when the database takes no writes, such as on a full or read-only disk. SQLite skips an unchanged row, so `now` must differ between probes. */
export const canWrite = (db: Database, now: number): boolean => {
  try {
    db.run(
      "INSERT INTO write_probe (id, written_at) VALUES (1, ?1) ON CONFLICT (id) DO UPDATE SET written_at = ?1",
      [now],
    );
    return true;
  } catch (error) {
    if (!(error instanceof SQLiteError)) throw error;
    logger.withError(error).warn("Database write probe failed");
    return false;
  }
};

export const openDatabase = (path: string): Database => {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path, { create: true, strict: true });
  db.run("PRAGMA journal_mode = WAL");
  // foreign_keys is a no-op inside a transaction, so it must be set before migrating
  db.run("PRAGMA foreign_keys = ON");
  db.run("PRAGMA busy_timeout = 5000");
  migrate(db);
  return db;
};
