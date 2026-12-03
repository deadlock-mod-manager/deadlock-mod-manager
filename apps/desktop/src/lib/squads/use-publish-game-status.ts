import type { GameActivity } from "@deadlock-mods/shared";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useLiveTeammates } from "@/hooks/use-live-match";
import logger from "@/lib/logger";
import { STALE_TIME_POLL } from "@/lib/query-constants";
import { usePersistedStore } from "@/lib/store";
import { isDmmSquadsOrigin } from "@/lib/sync/dmm-squads-backend";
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

const NO_TEAMMATES: readonly string[] = [];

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

export const clearRemoteGameStatus = async (origin: string): Promise<void> => {
  await sendGameStatus(origin, false, null);
};

/** Tells the sync server while the game runs, and what the user is doing in it, so squad members see it. */
export const usePublishGameStatus = () => {
  const gamePath = usePersistedStore((state) => state.gamePath);
  const syncServerUrl = usePersistedStore(activeSyncServerUrl);
  const showWhenInGame = usePersistedStore((state) => state.showWhenInGame);
  const { data: gameRunning = false } = useQuery({
    queryKey: ["is-game-running"],
    queryFn: isGameRunning,
    staleTime: STALE_TIME_POLL,
    enabled: !!gamePath,
  });
  const { data: snapshot } = useQuery({
    queryKey: ["game-activity"],
    queryFn: getGameActivity,
    refetchInterval: STALE_TIME_POLL,
    // The app is usually minimized while the user plays.
    refetchIntervalInBackground: true,
    enabled: gameRunning && showWhenInGame && syncServerUrl !== null,
  });
  const phase = snapshot?.phase ?? "unknown";
  const heroKey = snapshot?.heroKey ?? null;
  // Only the DMM backend matches friends by teammates. The last known team is kept while
  // the game runs, so it still counts in the queue before the next match.
  const reportTeammates =
    gameRunning && showWhenInGame && isDmmSquadsOrigin(syncServerUrl);
  const seenTeammates = useLiveTeammates(reportTeammates);
  const [coPlayers, setCoPlayers] = useState<readonly string[]>(NO_TEAMMATES);
  const nextCoPlayers = !reportTeammates
    ? NO_TEAMMATES
    : seenTeammates.length > 0
      ? seenTeammates
      : coPlayers;
  if (nextCoPlayers !== coPlayers) setCoPlayers(nextCoPlayers);
  const lastSent = useRef<SentGameStatus | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    if (syncServerUrl === null && lastSent.current === null) return;
    const activity = knownActivity({ phase, heroKey });

    const sync = async () => {
      try {
        const signedIn =
          syncServerUrl !== null && (await isSignedIn(syncServerUrl));
        const plan = shouldSendGameStatus({
          syncServerUrl,
          showWhenInGame,
          signedIn,
          gameRunning,
          activity,
          coPlayers,
          lastSent: lastSent.current,
          now: Date.now(),
        });
        if (plan.clear !== null) {
          if (await isSignedIn(plan.clear)) {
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
      } catch (error) {
        logger.withError(error).error("Publishing the game status failed");
      }
    };
    const enqueue = () => {
      queue.current = queue.current.then(sync);
    };

    const debounce = setTimeout(enqueue, GAME_STATUS_DEBOUNCE_MS);
    const heartbeat =
      gameRunning && showWhenInGame
        ? setInterval(enqueue, HEARTBEAT_CHECK_MS)
        : undefined;
    return () => {
      clearTimeout(debounce);
      clearInterval(heartbeat);
    };
  }, [syncServerUrl, showWhenInGame, gameRunning, phase, heroKey, coPlayers]);
};
