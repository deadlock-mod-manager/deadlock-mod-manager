import { z } from "zod";
import { steamId64Schema } from "./loadout.schemas";

export const STEAM_PROFILE_ROUTES = {
  vanity: "/v2/steam/vanity",
  personas: "/v2/steam/personas",
} as const;

/** The `<name>` of a `steamcommunity.com/id/<name>` custom profile link. */
export const steamVanityNameSchema = z.string().regex(/^[A-Za-z0-9_-]{2,32}$/);

export const steamVanityParamSchema = z.object({
  vanity: steamVanityNameSchema,
});

export const steamPersonaParamSchema = z.object({
  steamId: steamId64Schema,
});

/** Null when Steam knows no profile by that custom name. */
export const resolveSteamVanityResponseSchema = z.object({
  steamId: steamId64Schema.nullable(),
});

export const steamPersonaSchema = z.object({
  name: z.string().min(1).max(64),
  avatarUrl: z.string().url().nullable(),
});

/** Null when Steam knows no profile with that SteamID64. */
export const steamPersonaResponseSchema = steamPersonaSchema.nullable();

export type SteamPersona = z.infer<typeof steamPersonaSchema>;
