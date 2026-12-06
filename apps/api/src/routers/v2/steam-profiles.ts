import {
  resolveSteamVanityResponseSchema,
  STEAM_PROFILE_ROUTES,
  steamPersonaParamSchema,
  steamPersonaResponseSchema,
  steamVanityParamSchema,
} from "@deadlock-mods/shared";
import { CACHE_TTL } from "../../lib/constants";
import { env } from "../../lib/env";
import { createRateLimitMiddleware, protectedProcedure } from "../../lib/orpc";
import { cache } from "../../lib/redis";
import {
  fetchSteamPersona,
  resolveSteamVanity,
} from "../../services/steam-profiles";

const vanityRateLimit = createRateLimitMiddleware({
  maxRequests: 30,
  windowSeconds: 600,
  per: "user",
});
const personaRateLimit = createRateLimitMiddleware({
  maxRequests: 120,
  windowSeconds: 600,
  per: "user",
});

/** Steam Web API lookups for Squads, so the desktop never holds the key; answers carry nothing beyond the ID, name and avatar. */
export const steamProfilesRouter = {
  resolveSteamVanity: protectedProcedure
    .use(vanityRateLimit)
    .route({
      method: "GET",
      path: `${STEAM_PROFILE_ROUTES.vanity}/{vanity}`,
    })
    .input(steamVanityParamSchema)
    .output(resolveSteamVanityResponseSchema)
    .handler(({ input }) =>
      cache.wrap(
        `steam:vanity:${input.vanity.toLowerCase()}`,
        async () => ({
          steamId: await resolveSteamVanity(input.vanity, env.STEAM_API_KEY),
        }),
        CACHE_TTL.STEAM_VANITY,
      ),
    ),

  getSteamPersona: protectedProcedure
    .use(personaRateLimit)
    .route({
      method: "GET",
      path: `${STEAM_PROFILE_ROUTES.personas}/{steamId}`,
    })
    .input(steamPersonaParamSchema)
    .output(steamPersonaResponseSchema)
    .handler(async ({ input }) => {
      const { persona } = await cache.wrap(
        `steam:persona:${input.steamId}`,
        async () => ({
          persona: await fetchSteamPersona(input.steamId, env.STEAM_API_KEY),
        }),
        CACHE_TTL.STEAM_PERSONA,
      );
      return persona;
    }),
};
