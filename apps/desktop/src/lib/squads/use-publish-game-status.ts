import type { GameActivity } from "@deadlock-mods/shared";
import { useQuery } from "@tanstack/react-query";
import { useRef, useSyncExternalStore } from "react";
import { useLiveTeammates } from "./use-live-teammates";
import { hasTokens, onTokenChange } from "@/lib/auth/token";
import logger from "@/lib/logger";
import {
  REFETCH_INTERVAL_GAME_RUNNING,
  STALE_TIME_POLL,
} from "@/lib/query-constants";
import { usePersistedStore } from "@/lib/store";
import {
  dmmSquadsOrigin,
  isDmmSquadsOrigin,
} from "@/lib/sync/dmm-squads-backend";
import { getGameActivity, isGameRunning } from "@/lib/tauri-commands";
import { activeSyncServerUrl } from "./active-sync-server";
import { updateGameStatus } from "./squads-api";
import {
  GAME_STATUS_DEBOUNCE_MS,
  GAME_STATUS_HEARTBEAT_MS,
  knownActivity,
  type SentGameStatus,
  shouldSendGameStatus,
} from "./should-send-game-status";
import { isSignedIn } from "./use-publish-loadout";
import { useServerSync } from "./use-server-sync";

// Checked well inside the heartbeat, or a send stamped just after a tick waits a second period.
const HEARTBEAT_CHECK_MS = GAME_STATUS_HEARTBEAT_MS / 4;

/** One attempt, never rejects: a failure is logged and must not block the caller. */
const sendGameStatus = async (
  origin: string,
  inGame: boolean,
  activity: GameActivity | null,
  coPlayers: readonly string[] = [],
): Promise<boolean> => {
  try {
    await updateGameStatus(origin, {
      inGame,
      ...(activity && { activity }),
      ...(coPlayers.length > 0 && { coPlayers: [...coPlayers] }),
    });
    return true;
  } catch (error) {
    logger
      .withMetadata({ origin, inGame, phase: activity?.phase })
      .withError(error)
      .warn("Could not send the game status");
    return false;
  }
};

/** The DMM API takes presence from any signed-in user and ignores teammates from one without Steam. */
const canSendGameStatus = async (origin: string): Promise<boolean> =>
  (isDmmSquadsOrigin(origin) && hasTokens()) || isSignedIn(origin);

export const clearRemoteGameStatus = async (origin: string): Promise<void> => {
  await sendGameStatus(origin, false, null);
};

/** Tells the sync server while the game runs, and what the user is doing in it, so squad members see it. */
export const usePublishGameStatus = () => {
  const gamePath = usePersistedStore((state) => state.gamePath);
  const syncServerUrl = usePersistedStore(activeSyncServerUrl);
  const dmmSignedIn = useSyncExternalStore(onTokenChange, hasTokens);
  const statusOrigin =
    syncServerUrl ?? (dmmSignedIn ? dmmSquadsOrigin() : null);
  const showWhenInGame = usePersistedStore((state) => state.showWhenInGame);
  const publishing = statusOrigin !== null && showWhenInGame;
  // The app is usually minimized while the user plays.
  const { data: gameRunning = false } = useQuery({
    queryKey: ["is-game-running"],
    queryFn: isGameRunning,
    staleTime: STALE_TIME_POLL,
    refetchInterval: publishing ? REFETCH_INTERVAL_GAME_RUNNING : false,
    refetchIntervalInBackground: true,
    enabled: !!gamePath,
  });
  const { data: snapshot } = useQuery({
    queryKey: ["game-activity"],
    queryFn: getGameActivity,
    refetchInterval: STALE_TIME_POLL,
    refetchIntervalInBackground: true,
    enabled: gameRunning && publishing,
  });
  const phase = snapshot?.phase ?? "unknown";
  const heroKey = snapshot?.heroKey ?? null;
  // Only the DMM backend matches friends by teammates.
  const coPlayers = useLiveTeammates(
    gameRunning && showWhenInGame && isDmmSquadsOrigin(statusOrigin),
  );
  const lastSent = useRef<SentGameStatus | null>(null);

  useServerSync(() => {
    if (statusOrigin === null && lastSent.current === null) return null;
    const activity = knownActivity({ phase, heroKey });
    return {
      debounceMs: GAME_STATUS_DEBOUNCE_MS,
      failure: "Publishing the game status failed",
      sync: async () => {
        const signedIn =
          statusOrigin !== null && (await canSendGameStatus(statusOrigin));
        const plan = shouldSendGameStatus({
          syncServerUrl: statusOrigin,
          showWhenInGame,
          signedIn,
          gameRunning,
          activity,
          coPlayers,
          lastSent: lastSent.current,
          now: Date.now(),
        });
        if (plan.clear !== null) {
          if (await canSendGameStatus(plan.clear)) {
            await sendGameStatus(plan.clear, false, null);
          }
          lastSent.current = null;
        }
        if (
          plan.send &&
          (await sendGameStatus(
            plan.send.origin,
            plan.send.inGame,
            plan.send.activity,
            plan.send.coPlayers,
          ))
        ) {
          lastSent.current = { ...plan.send, at: Date.now() };
        }
      },
      subscribe: (schedule) => {
        if (!gameRunning || !showWhenInGame) return () => undefined;
        const heartbeat = setInterval(schedule, HEARTBEAT_CHECK_MS);
        return () => clearInterval(heartbeat);
      },
    };
  }, [statusOrigin, showWhenInGame, gameRunning, phase, heroKey, coPlayers]);
};
