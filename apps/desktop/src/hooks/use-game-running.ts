import { useQuery, useQueryClient } from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";
import { useEffect } from "react";
import { createLogger } from "@/lib/logger";
import { isGameRunning } from "@/lib/tauri-commands";

const logger = createLogger("game-running");

const GAME_RUNNING_KEY = ["is-game-running"] as const;

/**
 * Whether the game runs. The backend checks every few seconds and reports it.
 * `checkEvery` asks more often, for a caller that must not miss a short run.
 */
export const useGameRunningQuery = (
  enabled = true,
  checkEvery: number | false = false,
) =>
  useQuery({
    queryKey: GAME_RUNNING_KEY,
    queryFn: isGameRunning,
    staleTime: Infinity,
    refetchInterval: checkEvery,
    enabled,
  });

/** Applies the backend's reports. Mounted once for the whole app. */
export const useGameRunningEvents = (): void => {
  const queryClient = useQueryClient();

  useEffect(() => {
    const listening = listen<boolean>("game-running-checked", (event) =>
      queryClient.setQueryData(GAME_RUNNING_KEY, event.payload),
    );
    listening
      // The game may have started or stopped before the listener was in place.
      .then(() => queryClient.invalidateQueries({ queryKey: GAME_RUNNING_KEY }))
      .catch((error) => {
        logger.withError(error).error("Could not watch the game's state");
      });
    return () => {
      void listening.then((unlisten) => unlisten()).catch(() => undefined);
    };
  }, [queryClient]);
};
