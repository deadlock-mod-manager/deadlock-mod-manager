import type { SquadRequestRow } from "@deadlock-mods/database";
import type { FriendRequest } from "../schemas/friends.schemas";

export const toRequest = (row: SquadRequestRow): FriendRequest => ({
  id: row.id,
  steamId: row.steamId,
  name: row.name,
  avatarUrl: row.image,
  createdAt: row.createdAt.toISOString(),
});
