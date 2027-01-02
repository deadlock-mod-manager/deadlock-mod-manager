import type { FriendsMeV3 } from "@deadlock-mods/shared";
import { hashKey } from "@tanstack/react-query";
import { hasTokens, onTokenChange } from "@/lib/auth/token";
import { queryClient } from "@/lib/client";
import { createLogger } from "@/lib/logger";
import { STALE_TIME_API } from "@/lib/query-constants";
import { usePersistedStore } from "@/lib/store";
import { publishMods } from "./friends-api";
import { sharedModIds } from "./shared-mods";
import { friendsMeKey, friendsMeQuery } from "./use-friends";
import { loadoutInput } from "./use-publish-loadout";
import { useServerSync } from "./use-server-sync";

const logger = createLogger("friends");

const DEBOUNCE_MS = 2000;
const RETRY_MS = 60_000;

/** Keeps the mod list friends see up to date while the account shares it. */
export const usePublishMods = () =>
  useServerSync(() => {
    /** Null while what the server holds is not known. */
    let lastSent: string | null = null;
    /** The last pass could not finish: it failed, or the stored sign-in was not loaded yet. */
    let unfinished = false;
    return {
      debounceMs: DEBOUNCE_MS,
      failure: "Publishing the mod list failed",
      sync: async () => {
        unfinished = !hasTokens();
        if (unfinished) return;
        try {
          const me = await queryClient.fetchQuery({
            ...friendsMeQuery,
            staleTime: STALE_TIME_API,
          });
          const state = usePersistedStore.getState();
          // Finding a broken mod turns mods off and on by itself; the user's choice comes back after.
          if (!me.sharesMods || state.bisectSession) return;
          const remoteIds = sharedModIds(loadoutInput(state));
          const list = remoteIds.join();
          if (list === lastSent) return;
          // Set before the request, so turning sharing off during it still forgets it.
          lastSent = list;
          const { sharing } = await publishMods(remoteIds);
          if (!sharing) {
            lastSent = null;
            void queryClient.invalidateQueries({ queryKey: friendsMeKey });
          }
        } catch (error) {
          lastSent = null;
          unfinished = true;
          logger.withError(error).warn("Could not send the mod list");
        }
      },
      changed: (state, previous) =>
        state.localMods !== previous.localMods ||
        state.profiles !== previous.profiles ||
        state.activeProfileId !== previous.activeProfileId ||
        state.friendSkinRecords !== previous.friendSkinRecords ||
        state.bisectSession !== previous.bisectSession,
      subscribe: (schedule) => {
        const retry = setInterval(() => {
          if (unfinished) schedule();
        }, RETRY_MS);
        const meHash = hashKey(friendsMeKey);
        const stopMe = queryClient.getQueryCache().subscribe((event) => {
          if (
            event.type !== "updated" ||
            event.action.type !== "success" ||
            event.query.queryHash !== meHash
          ) {
            return;
          }
          const me = queryClient.getQueryData<FriendsMeV3>(friendsMeKey);
          // The server deletes the list when sharing goes off.
          if (!me?.sharesMods) lastSent = null;
          schedule();
        });
        const stopTokens = onTokenChange((signedIn) => {
          if (!signedIn) lastSent = null;
          schedule();
        });
        return () => {
          clearInterval(retry);
          stopMe();
          stopTokens();
        };
      },
    };
  });
