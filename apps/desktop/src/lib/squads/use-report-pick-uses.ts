import { NotFoundError } from "@deadlock-mods/common/client-errors";
import type { Squad } from "@deadlock-mods/shared";
import { hashKey } from "@tanstack/react-query";
import { useEffect } from "react";
import { getEnabledMods } from "@/hooks/use-bisect";
import { queryClient } from "@/lib/client";
import { createLogger } from "@/lib/logger";
import { type State, usePersistedStore } from "@/lib/store";
import { subscribeSyncLoginResults } from "@/lib/sync/use-sync-auth";
import { activeSyncServerUrl } from "./active-sync-server";
import { pickUsesToSend, type SentPickUses } from "./pick-uses";
import { setPickUses } from "./squads-api";
import { signedInSteamId } from "./use-publish-loadout";
import { squadsKey } from "./use-squads";

const logger = createLogger("squads");

const DEBOUNCE_MS = 2000;

const USE_INPUTS = [
  "localMods",
  "profiles",
  "activeProfileId",
  "shareSkins",
  "syncServerUrl",
  "experimentalFeatures",
] as const satisfies readonly (keyof State)[];

/** One reporting pass for `origin`; `sent` holds what each of its squads was last told. */
export const reportPickUses = async (
  origin: string,
  sent: Map<string, SentPickUses>,
  send: typeof setPickUses,
): Promise<void> => {
  const state = usePersistedStore.getState();
  const squads = queryClient.getQueryState<Squad[]>(squadsKey(origin));
  if (!squads?.data) return;
  const selfSteamId = await signedInSteamId(origin);
  if (selfSteamId === null) return;

  const reports = pickUsesToSend({
    squads: squads.data,
    selfSteamId,
    shareSkins: state.shareSkins,
    enabledRemoteIds: new Set(getEnabledMods(state).map((mod) => mod.remoteId)),
    sent,
    fetchedAt: squads.dataUpdatedAt,
  });
  let changed = false;
  for (const { squadId, enabledRemoteIds } of reports) {
    try {
      await send(origin, squadId, { enabledRemoteIds });
      sent.set(squadId, { remoteIds: enabledRemoteIds, at: Date.now() });
      changed = true;
    } catch (error) {
      if (error instanceof NotFoundError) continue;
      logger
        .withMetadata({ origin, squadId, count: enabledRemoteIds.length })
        .withError(error)
        .warn("Could not report the squad picks in use");
    }
  }
  if (changed) {
    void queryClient.invalidateQueries({ queryKey: squadsKey(origin) });
  }
};

/**
 * Tells each squad on the saved server which of its picks the active profile has enabled,
 * after the library or sharing changes and whenever the squads list is fetched.
 * A failed report is retried on the next change or fetch.
 */
export const useReportPickUses = () => {
  useEffect(() => {
    const sent = new Map<string, SentPickUses>();
    let sentOrigin: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let queue = Promise.resolve();

    const report = async () => {
      const origin = activeSyncServerUrl(usePersistedStore.getState());
      if (origin !== sentOrigin) {
        sent.clear();
        sentOrigin = origin;
      }
      if (origin !== null) await reportPickUses(origin, sent, setPickUses);
    };

    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        queue = queue.then(report).catch((error) => {
          logger.withError(error).error("Reporting squad picks in use failed");
        });
      }, DEBOUNCE_MS);
    };

    const unsubscribeStore = usePersistedStore.subscribe((state, previous) => {
      if (USE_INPUTS.some((key) => state[key] !== previous[key])) schedule();
    });
    const unsubscribeSquads = queryClient.getQueryCache().subscribe((event) => {
      const origin = activeSyncServerUrl(usePersistedStore.getState());
      if (
        origin !== null &&
        event.type === "updated" &&
        event.action.type === "success" &&
        event.query.queryHash === hashKey(squadsKey(origin))
      ) {
        schedule();
      }
    });
    const unsubscribeLogin = subscribeSyncLoginResults((result) => {
      if (result.server === sentOrigin) sent.clear();
      schedule();
    });
    schedule();

    return () => {
      clearTimeout(timer);
      unsubscribeStore();
      unsubscribeSquads();
      unsubscribeLogin();
    };
  }, []);
};
