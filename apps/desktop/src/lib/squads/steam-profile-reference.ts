import { steamId64Schema } from "@deadlock-mods/shared";

const PROFILE_URL =
  /^(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/profiles\/(\d+)\/?$/i;

/** A SteamID64 or its `steamcommunity.com/profiles/` link; custom `/id/` names need Steam to resolve, so they are refused. */
export const parseSteamProfileReference = (value: string): string | null => {
  const text = value.trim();
  const steamId = PROFILE_URL.exec(text)?.[1] ?? text;
  return steamId64Schema.safeParse(steamId).success ? steamId : null;
};
