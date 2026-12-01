import { useStartGame } from "@/components/providers/launch-repair";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { useCompatibilityReview } from "@/components/providers/compatibility-review";
import { useLaunchFixes } from "@/hooks/use-launch-fixes";
import { useSquadsHudLaunch } from "@/hooks/use-squads-hud";
import { launchWithCompatibilityReview } from "@/lib/launch-with-compatibility-review";
import { getLaunchErrorMessage } from "@/lib/launch-error";
import { useLaunchProgress } from "@/lib/launch-progress";
import { scheduleSquadsHudCleanup } from "@/lib/squads/squads-hud-library";
import logger from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import { getAdditionalArgs } from "@/lib/launch-options";

export const useLaunchMap = (onSuccess?: () => void) => {
  const { t } = useTranslation();
  const startGame = useStartGame();
  const getActiveProfile = usePersistedStore((state) => state.getActiveProfile);
  const queryClient = useQueryClient();
  const reviewCompatibility = useCompatibilityReview();
  const prepareModFixes = useLaunchFixes();
  const prepareSquadsHud = useSquadsHudLaunch();

  const launchMapMutation = useMutation({
    mutationFn: async (mapName: string) => {
      // One launch at a time, shared with normal launches and server joins.
      const { begin, finish } = useLaunchProgress.getState();
      const launchId = begin();
      if (launchId === null) {
        logger.info("Map launch ignored: another launch is in flight");
        return false;
      }
      let launched = false;
      try {
        await invoke("add_map_command_to_autoexec", { mapName });

        const activeProfile = getActiveProfile();
        const profileFolder = activeProfile?.folderName ?? null;

        const additionalArgs = await getAdditionalArgs();

        const finishSquadsHud = await prepareSquadsHud(profileFolder);
        if (!(await prepareModFixes(profileFolder, () => {}))) return false;
        launched = await launchWithCompatibilityReview(
          async () => {
            await finishSquadsHud();
            return startGame({
              vanilla: false,
              additionalArgs,
              profileFolder,
            });
          },
          () => reviewCompatibility(profileFolder),
          false,
        );

        if (!launched) return false;

        await queryClient.invalidateQueries({
          queryKey: ["is-game-running"],
        });
        return true;
      } finally {
        // A HUD prepared for a game that never started must not wait for a close.
        if (!launched) scheduleSquadsHudCleanup();
        finish(launchId);
      }
    },
    meta: {
      skipGlobalErrorHandler: true,
    },
    onSuccess: (launched) => {
      if (launched) onSuccess?.();
    },
    onError: (error) => {
      logger.errorOnly(error);
      toast.error(
        getLaunchErrorMessage(
          error,
          t("errors.gameLaunchFailed"),
          t("errors.genericMessage"),
        ),
      );
    },
  });

  return {
    launchMap: launchMapMutation.mutate,
    isPending: launchMapMutation.isPending,
  };
};
