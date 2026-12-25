import { DMM_FRIENDS_SQUAD_ID } from "@deadlock-mods/shared";
import { onTokenChange } from "@/lib/auth/token";
import { queryClient } from "@/lib/client";
import { createLogger } from "@/lib/logger";
import { type State, usePersistedStore } from "@/lib/store";
import {
  dmmSquadsOrigin,
  isDmmSquadsOrigin,
} from "@/lib/sync/dmm-squads-backend";
import { activeSyncServerUrl } from "./active-sync-server";
import { setSquadSharesSkins } from "./squads-api";
import { isSignedIn } from "./use-publish-loadout";
import { useServerSync } from "./use-server-sync";
import { squadsKey } from "./use-squads";

const logger = createLogger("squads");

const DEBOUNCE_MS = 2000;
const RETRY_MS = 60_000;

/** Null while DMM is not the server, or while "off" is only the default of a setup not saved yet. */
const sharingChoice = (state: State): boolean | null =>
  isDmmSquadsOrigin(activeSyncServerUrl(state)) &&
  (state.shareSkins || state.receptionDefault !== null)
    ? state.shareSkins
    : null;

/**
 * Keeps what the DMM API lets friends receive in step with the sharing switch.
 * Other servers hold that choice per squad, and the squad's menu sets it.
 */
export const usePublishSharing = () =>
  useServerSync(() => {
    /** Null while what the server holds is not known. */
    let lastSent: boolean | null = null;
    return {
      debounceMs: DEBOUNCE_MS,
      failure: "Publishing the sharing choice failed",
      sync: async () => {
        const origin = dmmSquadsOrigin();
        const choice = sharingChoice(usePersistedStore.getState());
        if (choice === null) {
          lastSent = null;
          return;
        }
        if (choice === lastSent || !(await isSignedIn(origin))) return;
        // Consent can change during the login check, which schedules another pass.
        if (sharingChoice(usePersistedStore.getState()) !== choice) return;
        // Set before the request, so a sign-out during it still forgets it.
        lastSent = choice;
        try {
          await setSquadSharesSkins(origin, DMM_FRIENDS_SQUAD_ID, choice);
        } catch (error) {
          lastSent = null;
          logger
            .withMetadata({ origin, sharesSkins: choice })
            .withError(error)
            .warn("Could not send the sharing choice");
          return;
        }
        void queryClient.invalidateQueries({ queryKey: squadsKey(origin) });
      },
      changed: (state, previous) =>
        sharingChoice(state) !== sharingChoice(previous),
      subscribe: (schedule) => {
        const retry = setInterval(schedule, RETRY_MS);
        // DMM sign-ins come through the token, not through the sync server sign-in.
        const stopTokens = onTokenChange((signedIn) => {
          if (!signedIn) lastSent = null;
          schedule();
        });
        return () => {
          clearInterval(retry);
          stopTokens();
        };
      },
    };
  });
