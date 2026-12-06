import { useQuery } from "@tanstack/react-query";
import { usePersistedStore } from "@/lib/store";
import { syncLoginStatusQuery } from "@/lib/sync/use-sync-auth";
import { activeSyncServerUrl } from "./active-sync-server";
import {
  type SuggestableMod,
  type SuggestTarget,
  suggestTargets,
} from "./suggest-targets";
import { SQUADS_POLL_INTERVAL_MS, squadsQuery } from "./use-squads";

type SuggestContext = {
  serverOrigin: string;
  targets: SuggestTarget[];
};

/** Reads the squads the bottom bar already polls; null hides the suggest action. */
export const useSuggestTargets = (
  mod: SuggestableMod,
): SuggestContext | null => {
  const serverOrigin = usePersistedStore(activeSyncServerUrl);
  const login = useQuery({
    ...syncLoginStatusQuery(serverOrigin ?? ""),
    enabled: serverOrigin !== null,
  });
  const signedIn = login.data?.signedIn === true;
  const squads = useQuery({
    ...squadsQuery(serverOrigin ?? ""),
    enabled: serverOrigin !== null && signedIn,
    staleTime: SQUADS_POLL_INTERVAL_MS,
  });
  const targets = suggestTargets({ signedIn, squads: squads.data, mod });
  return serverOrigin && targets ? { serverOrigin, targets } : null;
};
