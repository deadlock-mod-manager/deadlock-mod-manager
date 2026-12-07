import { createLogger } from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import { activeSyncServerUrl } from "./active-sync-server";
import type { MainRoster } from "./main-priorities";
import { shouldSendMains } from "./should-send-mains";
import { updateProfile } from "./squads-api";
import { isSignedIn } from "./use-publish-loadout";
import { useServerSync } from "./use-server-sync";

const logger = createLogger("squads");

const DEBOUNCE_MS = 2000;

/**
 * One attempt, never rejects: older servers refuse mains, and squads work without them.
 * Tiers always go with the mains, even empty: an absent field leaves the server's as they were.
 */
const sendMains = async (
  origin: string,
  { heroes, priorities }: MainRoster,
): Promise<boolean> => {
  try {
    await updateProfile(origin, {
      mains: [...heroes],
      mainPriorities: { ...priorities },
    });
    return true;
  } catch (error) {
    logger
      .withMetadata({ origin, count: heroes.length })
      .withError(error)
      .warn("Could not send the main heroes");
    return false;
  }
};

export const clearRemoteMains = async (origin: string): Promise<void> => {
  await sendMains(origin, { heroes: [], priorities: {} });
};

/** Keeps the main heroes the saved server shows to squads in step with the user's pick. */
export const usePublishMains = () =>
  useServerSync(() => {
    const lastSent = new Map<string, MainRoster>();
    let clearedThisSession = false;
    return {
      debounceMs: DEBOUNCE_MS,
      failure: "Publishing the main heroes failed",
      sync: async () => {
        const state = usePersistedStore.getState();
        const syncServerUrl = activeSyncServerUrl(state);
        const { mainHeroes, mainPriorities } = state;
        const roster = { heroes: mainHeroes, priorities: mainPriorities };
        if (
          syncServerUrl === null ||
          !shouldSendMains(
            roster,
            lastSent.get(syncServerUrl),
            clearedThisSession,
          ) ||
          !(await isSignedIn(syncServerUrl))
        ) {
          return;
        }
        if (await sendMains(syncServerUrl, roster)) {
          lastSent.set(syncServerUrl, roster);
          clearedThisSession = false;
        }
      },
      changed: (state, previous) => {
        if (state.mainHeroes.length === 0 && previous.mainHeroes.length > 0) {
          clearedThisSession = true;
        }
        return (
          state.mainHeroes !== previous.mainHeroes ||
          state.mainPriorities !== previous.mainPriorities ||
          state.syncServerUrl !== previous.syncServerUrl ||
          state.experimentalFeatures !== previous.experimentalFeatures
        );
      },
      signedIn: (server) => lastSent.delete(server),
    };
  });
