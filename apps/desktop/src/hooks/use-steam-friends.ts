import { useQuery } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { STALE_TIME_LOCAL } from "@/lib/query-constants";
import type { SteamFriendDto } from "@/types/generated/SteamFriendDto";

/** The local Steam friends cache of `steamId64`; empty when Steam cannot be read. */
export const useSteamFriends = (steamId64: string) =>
  useQuery({
    queryKey: ["steam-friends", steamId64],
    queryFn: () => invoke<SteamFriendDto[]>("get_steam_friends", { steamId64 }),
    staleTime: STALE_TIME_LOCAL,
    meta: { skipGlobalErrorHandler: true },
  });
