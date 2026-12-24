import { toast } from "@deadlock-mods/ui/components/sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  didGameExit,
  gameinfoAutoResetPauseCount,
  isGameinfoAutoResetPaused,
} from "@/lib/gameinfo-auto-reset";
import { useGameRunningQuery } from "@/hooks/use-game-running";
import logger from "@/lib/logger";
import { refreshGameinfoState } from "@/lib/gameinfo-reset";
import { usePersistedStore } from "@/lib/store";
import {
  gameinfoCleanupRevision,
  removeModSearchPaths,
} from "@/lib/tauri-commands";

const FAILED_TOAST_ID = "gameinfo-cleanup-failed";

/**
 * Removes DMM's mounts when Deadlock closes. Other tools' mounts and custom
 * game configuration remain in place. Opt-in through settings.
 */
export const useGameinfoAutoReset = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const gamePath = usePersistedStore((state) => state.gamePath);
  const autoResetEnabled = usePersistedStore(
    (state) => state.autoResetGameinfoOnExit,
  );
  const setLastLaunchVanilla = usePersistedStore(
    (state) => state.setLastLaunchVanilla,
  );
  const previousRunning = useRef<boolean | undefined>(undefined);
  const lastPauseCount = useRef(gameinfoAutoResetPauseCount());

  const { data: gameRunning } = useGameRunningQuery(
    !!gamePath && autoResetEnabled,
  );

  const { mutate: resetGameinfo } = useMutation({
    meta: { skipGlobalErrorHandler: true },
    mutationFn: async () => {
      const pauseCount = gameinfoAutoResetPauseCount();
      const revision = await gameinfoCleanupRevision();
      if (revision === null) return;
      if (
        isGameinfoAutoResetPaused() ||
        pauseCount !== gameinfoAutoResetPauseCount()
      )
        return;
      if (!(await removeModSearchPaths(revision))) return;
      // Same as a vanilla launch: the missing mod paths are on purpose, so the
      // "mods detached" banner stays quiet until the next modded launch.
      await refreshGameinfoState(queryClient, setLastLaunchVanilla);
      logger.info("Removed DMM search paths after the game closed");
      toast.dismiss(FAILED_TOAST_ID);
    },
    onError: (error) => {
      logger
        .withError(error)
        .error("Failed to remove DMM search paths after the game closed");
      toast.error(t("settings.dmmPathsRemovalFailed"), {
        id: FAILED_TOAST_ID,
        description: t("settings.dmmPathsRemovalFailedDescription"),
        duration: Number.POSITIVE_INFINITY,
      });
    },
  });

  useEffect(() => {
    const previous = previousRunning.current;
    previousRunning.current = gameRunning;
    const pauses = gameinfoAutoResetPauseCount();
    const pausedSinceLastPoll = pauses !== lastPauseCount.current;
    lastPauseCount.current = pauses;
    if (
      !autoResetEnabled ||
      pausedSinceLastPoll ||
      isGameinfoAutoResetPaused()
    ) {
      return;
    }
    if (didGameExit(previous, gameRunning)) resetGameinfo();
  }, [autoResetEnabled, gameRunning, resetGameinfo]);
};
