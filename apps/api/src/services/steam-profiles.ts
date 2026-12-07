import { ProviderError } from "@deadlock-mods/common";
import {
  type SteamPersona,
  steamId64Schema,
  steamPersonaSchema,
} from "@deadlock-mods/shared";
import { z } from "zod";

const STEAM_USER_API = "https://api.steampowered.com/ISteamUser";
const REQUEST_TIMEOUT_MS = 5_000;
const VANITY_RESOLVED = 1;

const vanityResponseSchema = z.object({
  response: z.object({
    success: z.number(),
    steamid: z.string().optional(),
  }),
});

const playerSummariesSchema = z.object({
  response: z.object({
    players: z.array(
      z.object({
        steamid: z.string(),
        personaname: z.string(),
        avatarmedium: z.string().optional(),
      }),
    ),
  }),
});

/** The key travels in the query string, so neither the URL nor a fetch failure may reach an error or a log. */
const callSteamUserApi = async <T>(
  method: string,
  params: Record<string, string>,
  schema: z.ZodType<T>,
  apiKey: string,
  fetcher: typeof fetch,
): Promise<T> => {
  const url = new URL(`${STEAM_USER_API}/${method}/`);
  url.search = new URLSearchParams({ ...params, key: apiKey }).toString();
  let response: Response;
  try {
    response = await fetcher(url, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new ProviderError(`Steam ${method} is unreachable`);
  }
  if (!response.ok) {
    throw new ProviderError(`Steam ${method} answered ${response.status}`);
  }
  const parsed = schema.safeParse(await response.json());
  if (!parsed.success) {
    throw new ProviderError(`Steam ${method} answered an unexpected shape`);
  }
  return parsed.data;
};

const isSteamAvatarUrl = (value: string): boolean => {
  if (!URL.canParse(value)) return false;
  const { protocol, hostname } = new URL(value);
  return protocol === "https:" && hostname.endsWith(".steamstatic.com");
};

/** The SteamID64 behind a `steamcommunity.com/id/<vanity>` link, or null when no profile uses that name. */
export const resolveSteamVanity = async (
  vanity: string,
  apiKey: string,
  fetcher: typeof fetch = fetch,
): Promise<string | null> => {
  const { response } = await callSteamUserApi(
    "ResolveVanityURL/v1",
    { vanityurl: vanity, url_type: "1" },
    vanityResponseSchema,
    apiKey,
    fetcher,
  );
  if (response.success !== VANITY_RESOLVED) return null;
  const steamId = steamId64Schema.safeParse(response.steamid);
  return steamId.success ? steamId.data : null;
};

export const fetchSteamPersona = async (
  steamId: string,
  apiKey: string,
  fetcher: typeof fetch = fetch,
): Promise<SteamPersona | null> => {
  const { response } = await callSteamUserApi(
    "GetPlayerSummaries/v2",
    { steamids: steamId },
    playerSummariesSchema,
    apiKey,
    fetcher,
  );
  const player = response.players.find((entry) => entry.steamid === steamId);
  if (!player) return null;
  const persona = steamPersonaSchema.safeParse({
    name: player.personaname,
    avatarUrl:
      player.avatarmedium && isSteamAvatarUrl(player.avatarmedium)
        ? player.avatarmedium
        : null,
  });
  return persona.success ? persona.data : null;
};
