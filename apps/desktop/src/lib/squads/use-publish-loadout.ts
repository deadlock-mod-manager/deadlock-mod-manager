import {
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "@deadlock-mods/common/client-errors";
import type { Loadout } from "@deadlock-mods/shared";
import { useMutation } from "@tanstack/react-query";
import { useRef } from "react";
import { getEnabledMods } from "@/hooks/use-bisect";
import { queryClient } from "@/lib/client";
import { useLaunchProgress } from "@/lib/launch-progress";
import logger from "@/lib/logger";
import { type State, usePersistedStore } from "@/lib/store";
import { syncLoginStatusQuery } from "@/lib/sync/use-sync-auth";
import type { SyncLoginStatus } from "@/lib/sync/sync-schemas";
import { ModStatus } from "@/types/mods";
import {
  activeSyncServerUrl,
  nextMatchFriendSkinsOn,
} from "./active-sync-server";
import {
  type BuildLoadoutInput,
  buildLoadout,
  shownOwnPicks,
} from "./build-loadout";
import { useHotSwapStatus } from "./hot-swap";
import { friendPlacedModIds, hasSquadWork } from "./provenance";
import { EMPTY_LOADOUT, shouldPublish } from "./should-publish";
import { putLoadout } from "./squads-api";
import { squadsKey } from "./use-squads";
import { useServerSync } from "./use-server-sync";

const DEBOUNCE_MS = 5000;
const MAX_RETRIES = 5;
const MAX_RETRY_DELAY_MS = 30_000;

type PublishVariables = { origin: string; loadout: Loadout };

const mayPublish = ({ origin, loadout }: PublishVariables) => {
  if (loadout.heroes.length === 0) return true;
  const state = usePersistedStore.getState();
  return state.shareSkins && activeSyncServerUrl(state) === origin;
};

/**
 * What the active profile publishes from: friend skins on it stay out, the
 * skins they replaced stay in. With the next-match option on, a skin picked in
 * game is the hero's skin from the pick on, not from the game's close.
 */
export const loadoutInput = (state: State): BuildLoadoutInput => {
  const records = state.friendSkinRecords.filter(
    (record) => record.profileId === state.activeProfileId,
  );
  const displaced = new Set(
    records.flatMap((record) => record.displacedRemoteIds),
  );
  return {
    mods: getEnabledMods(state),
    friendPlacedModIds: friendPlacedModIds(records),
    displacedMods: state.localMods.filter(
      (mod) =>
        displaced.has(mod.remoteId) && mod.status !== ModStatus.Installed,
    ),
    mainHeroes: state.mainHeroes,
    ownPicks: nextMatchFriendSkinsOn(state)
      ? shownOwnPicks(
          state.ownSkinPicks.filter(
            (pick) => pick.profileId === state.activeProfileId,
          ),
          state.localMods,
          useHotSwapStatus.getState().status,
        )
      : new Map(),
  };
};

/** One attempt, never rejects: used while leaving a server, where a failure must not block. */
export const clearRemoteLoadout = async (origin: string): Promise<void> => {
  try {
    await putLoadout(origin, EMPTY_LOADOUT);
  } catch (error) {
    logger
      .withMetadata({ origin })
      .withError(error)
      .warn("Could not clear the loadout before leaving the server");
  }
};

type LaunchSnapshot = ReturnType<typeof useLaunchProgress.getState>;

const isRandomizerPending = ({ progress }: LaunchSnapshot): boolean =>
  progress?.current === "randomizingSkins" ||
  progress?.current === "randomizingMods";

const isRetryable = (error: Error): boolean =>
  !(
    error instanceof UnauthorizedError ||
    error instanceof ForbiddenError ||
    error instanceof NotFoundError ||
    error instanceof ValidationError
  );

const readLoginStatus = (origin: string): Promise<SyncLoginStatus | null> =>
  queryClient
    .fetchQuery({
      ...syncLoginStatusQuery(origin),
      staleTime: 0,
      meta: { skipGlobalErrorHandler: true },
    })
    .catch((error) => {
      logger
        .withMetadata({ origin })
        .withError(error)
        .warn("Could not read the sync login status");
      return null;
    });

export const isSignedIn = async (origin: string): Promise<boolean> =>
  (await readLoginStatus(origin))?.signedIn === true;

/** Null while signed out of `origin` or when the status cannot be read. */
export const signedInSteamId = async (
  origin: string,
): Promise<string | null> => {
  const status = await readLoginStatus(origin);
  return status?.signedIn ? status.steamId : null;
};

/** One publishing pass; `lastPublished` holds what each origin was last sent. */
export const syncLoadout = async (
  lastPublished: Map<string, Loadout>,
  publish: (variables: PublishVariables) => Promise<void>,
): Promise<void> => {
  const state = usePersistedStore.getState();
  const syncServerUrl = activeSyncServerUrl(state);
  // An origin published to earlier still needs its clear.
  if (
    !hasSquadWork(syncServerUrl, state.friendSkinRecords) &&
    lastPublished.size === 0
  ) {
    return;
  }
  const signedIn =
    syncServerUrl !== null &&
    (state.shareSkins || !lastPublished.has(syncServerUrl))
      ? await isSignedIn(syncServerUrl)
      : false;
  const { loadout } = buildLoadout(loadoutInput(state));
  const plan = shouldPublish({
    syncServerUrl,
    shareSkins: state.shareSkins,
    signedIn,
    builtLoadout: loadout,
    lastPublished,
    gameLaunchRandomizerPending: isRandomizerPending(
      useLaunchProgress.getState(),
    ),
  });
  for (const origin of plan.clear) {
    if (await isSignedIn(origin)) {
      await publish({ origin, loadout: EMPTY_LOADOUT });
    }
    lastPublished.set(origin, EMPTY_LOADOUT);
  }
  if (plan.publish && mayPublish(plan.publish)) {
    await publish(plan.publish);
    // The user's own row reads the loadout back from the squads list.
    void queryClient.invalidateQueries({
      queryKey: squadsKey(plan.publish.origin),
    });
  }
};

/**
 * Returns whether the loadout was sent. React Query holds its own retries while
 * the page is hidden, which is most of a match.
 */
const publishWithRetries = async (
  variables: PublishVariables,
): Promise<boolean> => {
  for (let attempt = 0; ; attempt += 1) {
    // Consent can change during the retry delay.
    if (!mayPublish(variables)) return false;
    try {
      await putLoadout(variables.origin, variables.loadout);
      return true;
    } catch (error) {
      if (
        attempt >= MAX_RETRIES ||
        !(error instanceof Error) ||
        !isRetryable(error)
      ) {
        throw error;
      }
      const delay = Math.min(1000 * 2 ** attempt, MAX_RETRY_DELAY_MS);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
};

/** Keeps the active profile's shared skins on the sync server up to date. */
export const usePublishLoadout = () => {
  const lastPublished = useRef(new Map<string, Loadout>());
  const { mutateAsync } = useMutation({
    mutationKey: ["sync", "publish-loadout"],
    mutationFn: publishWithRetries,
    meta: { skipGlobalErrorHandler: true },
  });

  useServerSync(() => {
    const publish = async (variables: PublishVariables) => {
      try {
        if (await mutateAsync(variables)) {
          lastPublished.current.set(variables.origin, variables.loadout);
        }
      } catch (error) {
        logger
          .withMetadata({ origin: variables.origin })
          .withError(error)
          .warn("Could not publish the loadout");
      }
    };
    return {
      debounceMs: DEBOUNCE_MS,
      failure: "Publishing the loadout failed",
      sync: () => syncLoadout(lastPublished.current, publish),
      changed: (state, previous) =>
        state.localMods !== previous.localMods ||
        state.profiles !== previous.profiles ||
        state.activeProfileId !== previous.activeProfileId ||
        state.syncServerUrl !== previous.syncServerUrl ||
        state.shareSkins !== previous.shareSkins ||
        state.friendSkinRecords !== previous.friendSkinRecords ||
        state.mainHeroes !== previous.mainHeroes ||
        state.experimentalFeatures !== previous.experimentalFeatures ||
        state.ownSkinPicks !== previous.ownSkinPicks ||
        state.hotSwapEnabled !== previous.hotSwapEnabled,
      subscribe: (schedule) => {
        // A pick counts once the next match is known to show it.
        const stopHotSwap = useHotSwapStatus.subscribe(schedule);
        const stopLaunch = useLaunchProgress.subscribe((state, previous) => {
          if (isRandomizerPending(previous) && !isRandomizerPending(state)) {
            schedule();
          }
        });
        return () => {
          stopHotSwap();
          stopLaunch();
        };
      },
      // A new sign-in may be another account, so the old publish says nothing about it.
      signedIn: (server) => lastPublished.current.delete(server),
    };
  }, [mutateAsync]);
};
