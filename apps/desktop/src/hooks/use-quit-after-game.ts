import { getCurrentWindow } from "@tauri-apps/api/window";
import { exit } from "@tauri-apps/plugin-process";
import { useEffect, useRef } from "react";
import { useGameRunningQuery } from "@/hooks/use-game-running";
import { useLaunchProgress } from "@/lib/launch-progress";
import { createLogger } from "@/lib/logger";
import { startedSilently } from "@/lib/runtime-bootstrap";
import { flushPendingWrites } from "@/lib/store/storage";

const logger = createLogger("quit-after-game");

// leaves time for the crash check to report
const QUIT_DELAY_MS = 15_000;

const quitIfUnused = async () => {
  if (useLaunchProgress.getState().inFlight !== null) return;
  try {
    if (await getCurrentWindow().isVisible()) return;
    await flushPendingWrites();
    await exit(0);
  } catch (error) {
    logger.withError(error).error("Failed to exit after the game closed");
  }
};

export const useQuitAfterGame = () => {
  const enabled = startedSilently();
  const { data: gameRunning = false } = useGameRunningQuery(enabled);
  const hasRun = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    if (gameRunning) {
      hasRun.current = true;
      return;
    }
    if (!hasRun.current) return;
    const timeout = setTimeout(quitIfUnused, QUIT_DELAY_MS);
    return () => clearTimeout(timeout);
  }, [enabled, gameRunning]);
};
