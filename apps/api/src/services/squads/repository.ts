import { db, SquadRepository } from "@deadlock-mods/database";

export const squads = new SquadRepository(db);
