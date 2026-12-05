import { db, SourceDirectoryRepository } from "@deadlock-mods/database";

export const sourceDirectoryRepository = new SourceDirectoryRepository(db);
