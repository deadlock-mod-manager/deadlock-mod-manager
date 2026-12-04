import { skipToken, useQuery } from "@tanstack/react-query";
import { usePersistedStore } from "@/lib/store";
import { syncLoginStatusKey } from "@/lib/sync/sync-client";
import { squadsBackend } from "@/lib/sync/squads-backends";
import { activeSyncServerUrl } from "./active-sync-server";
import { listSquads } from "./squads-api";
import {
  type SuggestableMod,
  type SuggestTarget,
  suggestTargets,
} from "./suggest-targets";
import { SQUADS_POLL_INTERVAL_MS, squadsKey } from "./use-squads";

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
    queryKey: syncLoginStatusKey(serverOrigin ?? ""),
    queryFn: serverOrigin
      ? () => squadsBackend.loginStatus(serverOrigin)
      : skipToken,
  });
  const signedIn = login.data?.signedIn === true;
  const squads = useQuery({
    queryKey: squadsKey(serverOrigin ?? ""),
    queryFn:
      serverOrigin && signedIn ? () => listSquads(serverOrigin) : skipToken,
    staleTime: SQUADS_POLL_INTERVAL_MS,
    retry: false,
    meta: { skipGlobalErrorHandler: true },
  });
  const targets = suggestTargets({ signedIn, squads: squads.data, mod });
  return serverOrigin && targets ? { serverOrigin, targets } : null;
};
