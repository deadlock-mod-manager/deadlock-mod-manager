import { activeSyncServerUrl } from "@/lib/squads/active-sync-server";
import { useSquads } from "@/lib/squads/use-squads";
import { usePersistedStore } from "@/lib/store";
import { useSyncLoginStatus } from "@/lib/sync/use-sync-auth";

/** The user's squads on the active server, once signed in; shares the Squads page's cache. */
export const useWardrobeSquads = () => {
  const origin = usePersistedStore(activeSyncServerUrl) ?? "";
  const login = useSyncLoginStatus(origin, { enabled: origin !== "" });
  const selfSteamId =
    origin && login.isSuccess && login.data.signedIn
      ? login.data.steamId
      : null;
  const squads = useSquads(origin, {
    enabled: selfSteamId !== null,
    poll: false,
  });
  return selfSteamId && squads.isSuccess
    ? { squads: squads.data, selfSteamId }
    : null;
};
