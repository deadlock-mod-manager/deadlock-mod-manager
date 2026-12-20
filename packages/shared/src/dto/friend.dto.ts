import type { SquadRequestRow } from "@deadlock-mods/database";
import type { FriendRequestV3 } from "../schemas/friends-v3.schemas";
import type { FriendRequest } from "../schemas/friends.schemas";

/** Steam avatar URLs are keyed by image hash; Discord and GitHub avatar URLs carry the account ID. */
const ANONYMOUS_AVATAR_HOSTS: ReadonlySet<string> = new Set([
  "avatars.steamstatic.com",
  "avatars.akamai.steamstatic.com",
  "avatars.cloudflare.steamstatic.com",
  "avatars.fastly.steamstatic.com",
  "steamcdn-a.akamaihd.net",
]);

export const isSteamAvatarUrl = (value: string): boolean => {
  const url = URL.parse(value);
  return url?.protocol === "https:" && ANONYMOUS_AVATAR_HOSTS.has(url.hostname);
};

/** The avatar to show someone who isn't a friend yet, or null when its URL would identify the account. */
export const strangerAvatarUrl = (image: string | null): string | null =>
  image && isSteamAvatarUrl(image) ? image : null;

export const toRequest = (
  row: SquadRequestRow & { steamId: string },
): FriendRequest => ({
  id: row.id,
  steamId: row.steamId,
  name: row.name,
  avatarUrl: strangerAvatarUrl(row.image),
  createdAt: row.createdAt.toISOString(),
});

export const toRequestV3 = (row: SquadRequestRow): FriendRequestV3 => ({
  id: row.id,
  userId: row.userId,
  name: row.displayName ?? row.name,
  avatarUrl: strangerAvatarUrl(row.image),
  createdAt: row.createdAt.toISOString(),
});
