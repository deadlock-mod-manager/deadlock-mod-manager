import type { Database } from "bun:sqlite";
import { RuntimeError } from "@deadlock-mods/common";
import {
  type Loadout,
  loadoutSchema,
  type OwnLoadout,
} from "@deadlock-mods/shared";
import { logger } from "../logger";

export interface LoadoutRow {
  loadout: string;
  revision: number;
  updated_at: number;
}

let invalidLoadoutLogged = false;

const parseStoredLoadout = (stored: string): Loadout | null => {
  try {
    const parsed = loadoutSchema.safeParse(JSON.parse(stored));
    if (parsed.success) return parsed.data;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  if (!invalidLoadoutLogged) {
    invalidLoadoutLogged = true;
    logger.warn("Serving a stored loadout that fails the schema as none");
  }
  return null;
};

export const ownLoadout = (row: LoadoutRow, loadout: Loadout): OwnLoadout => ({
  revision: row.revision,
  updatedAt: new Date(row.updated_at).toISOString(),
  loadout,
});

/** Null when the stored loadout no longer passes the schema, such as one published under a larger cap. */
export const toOwnLoadout = (row: LoadoutRow): OwnLoadout | null => {
  const loadout = parseStoredLoadout(row.loadout);
  return loadout && ownLoadout(row, loadout);
};

export const findLoadout = (db: Database, steamId: string): LoadoutRow | null =>
  db
    .query<LoadoutRow, [string]>(
      "SELECT loadout, revision, updated_at FROM loadouts WHERE steam_id = ?",
    )
    .get(steamId);

export const publishLoadout = (
  db: Database,
  steamId: string,
  loadout: Loadout,
  now: number,
): LoadoutRow => {
  const row = db
    .query<LoadoutRow, [string, string, number]>(
      `INSERT INTO loadouts (steam_id, loadout, revision, updated_at) VALUES (?1, ?2, 1, ?3)
       ON CONFLICT (steam_id) DO UPDATE SET
         loadout = excluded.loadout,
         revision = loadouts.revision + 1,
         updated_at = excluded.updated_at
       RETURNING loadout, revision, updated_at`,
    )
    .get(steamId, JSON.stringify(loadout), now);
  if (!row) throw new RuntimeError("Loadout upsert returned no row");
  return row;
};
