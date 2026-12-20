import {
  resolveSteamVanityResponseSchema,
  STEAM_PROFILE_ROUTES,
  type SteamPersona,
  steamPersonaResponseSchema,
} from "@deadlock-mods/shared";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { skipToken, useMutation, useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { hasTokens, onTokenChange } from "@/lib/auth/token";
import { createLogger } from "@/lib/logger";
import { dmmRequest } from "@/lib/sync/dmm-squads-backend";
import {
  parseSteamProfileReference,
  parseSteamVanityName,
} from "./steam-profile-reference";

const logger = createLogger("squads");

const PERSONA_STALE_MS = 60 * 60 * 1000;

const resolveSteamVanity = async (vanity: string): Promise<string | null> => {
  const { steamId } = await dmmRequest(
    "GET",
    `${STEAM_PROFILE_ROUTES.vanity}/${encodeURIComponent(vanity)}`,
    resolveSteamVanityResponseSchema,
  );
  return steamId;
};

const getSteamPersona = (steamId: string): Promise<SteamPersona | null> =>
  dmmRequest(
    "GET",
    `${STEAM_PROFILE_ROUTES.personas}/${steamId}`,
    steamPersonaResponseSchema,
  );

type SteamProfileLookup =
  | { kind: "found"; steamId: string }
  /** Neither a SteamID64, a profile link nor a custom name. */
  | { kind: "invalid" }
  /** A custom name, which only the DMM API can resolve. */
  | { kind: "signedOut" }
  /** A well-formed custom name that no profile uses. */
  | { kind: "unknown" };

/**
 * The SteamID64 behind a pasted ID, `/profiles/` link or `/id/` custom link. Rejects when the DMM
 * API fails.
 */
const resolveSteamProfileReference = async (
  value: string,
): Promise<SteamProfileLookup> => {
  const steamId = parseSteamProfileReference(value);
  if (steamId !== null) return { kind: "found", steamId };
  const vanity = parseSteamVanityName(value);
  if (vanity === null) return { kind: "invalid" };
  if (!hasTokens()) return { kind: "signedOut" };
  const resolved = await resolveSteamVanity(vanity);
  return resolved === null
    ? { kind: "unknown" }
    : { kind: "found", steamId: resolved };
};

/** Resolves pasted profile references; a failed lookup is logged and shown as `failureMessage`. */
export const useResolveSteamProfile = (failureMessage: string) =>
  useMutation({
    mutationFn: resolveSteamProfileReference,
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).warn("Failed to resolve a Steam profile link");
      toast.error(failureMessage);
    },
  });

const useDmmSignedIn = (): boolean =>
  useSyncExternalStore(onTokenChange, hasTokens);

/** Steam's current name and avatar for a SteamID64, while signed in to DMM; null when Steam knows no such profile. */
export const useSteamPersona = (
  steamId: string | null,
): SteamPersona | null | undefined => {
  const signedIn = useDmmSignedIn();
  const { data } = useQuery({
    queryKey: ["steam-persona", steamId],
    queryFn: signedIn && steamId ? () => getSteamPersona(steamId) : skipToken,
    staleTime: PERSONA_STALE_MS,
    gcTime: PERSONA_STALE_MS,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });
  return data;
};
