import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import logger from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import { nextMatchSkinsOn } from "@/lib/next-match-skins";
import { showPause } from "./hot-swap";
import {
  type MatchmakingPause,
  matchmakingPause,
  pauseTransition,
} from "./matchmaking-guard";
import {
  getMatchmakingGuard,
  setMatchmakingGuard,
} from "./next-match-commands";
import { requestReception } from "./reception";

/** Only for the notice: the backend's guard takes the skins out on its own. */
const GUARD_INTERVAL_MS = 2_000;

/**
 * Turns the backend's matchmaking guard on with hot swap and its pause, shows
 * when it holds the skins out, and brings them back once the pause ends.
 */
export const useMatchmakingGuard = (gameRunning: boolean) => {
  const guardOn = usePersistedStore(
    (state) => nextMatchSkinsOn(state) && state.hotSwapMatchmakingGuard,
  );
  useEffect(() => {
    setMatchmakingGuard(guardOn).catch((error) => {
      logger
        .withError(error)
        .warn("Could not turn the matchmaking guard on or off");
    });
  }, [guardOn]);
  const watching = gameRunning && guardOn;
  const { data: guard, isError } = useQuery({
    queryKey: ["matchmaking-guard"],
    queryFn: getMatchmakingGuard,
    enabled: watching,
    refetchInterval: watching ? GUARD_INTERVAL_MS : false,
    // The app is usually minimized or in the tray while the player queues.
    refetchIntervalInBackground: true,
    meta: { skipGlobalErrorHandler: true },
  });
  // Undefined until the first read, so app start does not count as a pause.
  const pause: MatchmakingPause | null | undefined = !watching
    ? null
    : isError
      ? matchmakingPause(null)
      : guard && matchmakingPause(guard);
  const previous = useRef<MatchmakingPause | null>(null);

  useEffect(() => {
    if (pause === undefined) return;
    const transition = pauseTransition(previous.current, pause);
    previous.current = pause;
    if (transition === "resume") void requestReception("change");
    if (transition === "pause" && pause) showPause(pause);
  }, [pause]);
};
