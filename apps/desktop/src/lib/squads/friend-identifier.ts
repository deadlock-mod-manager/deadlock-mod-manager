import {
  discordIdSchema,
  discordUsernameSchema,
  friendSearchQuerySchema,
} from "@deadlock-mods/shared";
import {
  parseSteamProfileReference,
  parseSteamVanityName,
} from "./steam-profile-reference";

export type FriendIdentifier =
  | { kind: "steamId"; steamId: string }
  | { kind: "steamVanity"; vanity: string }
  | { kind: "discordId"; discordId: string }
  | { kind: "discordUsername"; username: string }
  | { kind: "nameQuery"; query: string }
  | { kind: "invalid" }
  | { kind: "empty" };

const PERSONAL_STEAM_ID64 = /^7656119\d{10}$/;
const STEAM_COMMUNITY = /steamcommunity\.com/i;

/**
 * What the add-a-friend field holds. Personal SteamID64s sit inside Discord's snowflake range, so a
 * bare number is Steam only with Steam's `7656119` prefix. A Discord username needs a leading `@`,
 * so a bare word stays a name search and can never reach a stranger owning that handle.
 */
export const parseFriendIdentifier = (value: string): FriendIdentifier => {
  const text = value.trim();
  if (text === "") return { kind: "empty" };
  if (PERSONAL_STEAM_ID64.test(text)) return { kind: "steamId", steamId: text };
  if (discordIdSchema.safeParse(text).success) {
    return { kind: "discordId", discordId: text };
  }
  if (STEAM_COMMUNITY.test(text)) {
    const steamId = parseSteamProfileReference(text);
    if (steamId !== null) return { kind: "steamId", steamId };
    const vanity = parseSteamVanityName(text);
    return vanity === null
      ? { kind: "invalid" }
      : { kind: "steamVanity", vanity };
  }
  if (text.startsWith("@")) {
    const username = text.slice(1).toLowerCase();
    return discordUsernameSchema.safeParse(username).success
      ? { kind: "discordUsername", username }
      : { kind: "invalid" };
  }
  const query = friendSearchQuerySchema.safeParse({ q: text });
  return query.success
    ? { kind: "nameQuery", query: query.data.q }
    : { kind: "invalid" };
};
