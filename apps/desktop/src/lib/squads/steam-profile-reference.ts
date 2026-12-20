import { steamId64Schema, steamVanityNameSchema } from "@deadlock-mods/shared";

const PROFILE_URL =
  /^(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/profiles\/(\d+)\/?$/i;
const VANITY_URL =
  /^(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/id\/([^/?#\s]+)\/?$/i;

/** A SteamID64 or its `steamcommunity.com/profiles/` link; custom `/id/` names need Steam to resolve, see `parseSteamVanityName`. */
export const parseSteamProfileReference = (value: string): string | null => {
  const text = value.trim();
  const steamId = PROFILE_URL.exec(text)?.[1] ?? text;
  return steamId64Schema.safeParse(steamId).success ? steamId : null;
};

/** The custom name in a `steamcommunity.com/id/<name>` link. */
export const parseSteamVanityName = (value: string): string | null => {
  const name = VANITY_URL.exec(value.trim())?.[1];
  return name !== undefined && steamVanityNameSchema.safeParse(name).success
    ? name
    : null;
};
