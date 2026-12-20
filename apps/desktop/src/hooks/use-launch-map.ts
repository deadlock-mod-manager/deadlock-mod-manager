import { useStartGame } from "@/components/providers/launch-repair";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { useCompatibilityReview } from "@/components/providers/compatibility-review";
import { useLaunchFixes } from "@/hooks/use-launch-fixes";
import { launchWithCompatibilityReview } from "@/lib/launch-with-compatibility-review";
import { getLaunchErrorMessage } from "@/lib/launch-error";
import { useLaunchProgress } from "@/lib/launch-progress";
import logger from "@/lib/logger";
import { removeSquadsHud } from "@/lib/squads/squads-hud-library";
import { useSquadsLaunch } from "@/lib/squads/use-squads-launch";
import { usePersistedStore } from "@/lib/store";
import { isTauriError } from "@/types/tauri";
import { getAdditionalArgs } from "@/lib/launch-options";

export const useLaunchMap = (onSuccess?: () => void) => {
  const { t } = useTranslation();
  const startGame = useStartGame();
  const getActiveProfile = usePersistedStore((state) => state.getActiveProfile);
  const queryClient = useQueryClient();
  const reviewCompatibility = useCompatibilityReview();
  const prepareModFixes = useLaunchFixes();
  const squadsLaunch = useSquadsLaunch();

  const launchMapMutation = useMutation({
    mutationFn: async (mapName: string) => {
      const { begin, finish, isCancelled } = useLaunchProgress.getState();
      const launchId = begin();
      if (launchId === null) {
        logger.info("Map launch ignored: another launch is in flight");
        return false;
      }
      let cleanUpHud = false;
      try {
        await invoke("add_map_command_to_autoexec", { mapName });

        const activeProfile = getActiveProfile();
        const profileFolder = activeProfile?.folderName ?? null;

        const additionalArgs = await getAdditionalArgs();

        cleanUpHud = true;
        const finishSquadsHud = await squadsLaunch.prepareHud(profileFolder);
        if (!(await prepareModFixes(profileFolder, () => {}))) return false;
        const launched = await launchWithCompatibilityReview(
          async () => {
            if (isCancelled(launchId)) return false;
            await finishSquadsHud();
            if (isCancelled(launchId)) return false;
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

        cleanUpHud = false;
        await queryClient.invalidateQueries({
          queryKey: ["is-game-running"],
        });
        return true;
      } catch (error) {
        if (isTauriError(error) && error.kind === "launchFromWrapper") {
          cleanUpHud = false;
        }
        throw error;
      } finally {
        try {
          if (cleanUpHud) await removeSquadsHud();
        } finally {
          finish(launchId);
        }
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
      // The map is prepared; the player starts the game from their wrapper.
      if (isTauriError(error) && error.kind === "launchFromWrapper") {
        onSuccess?.();
      }
      toast.error(
        getLaunchErrorMessage(
          error,
          {
            gameLaunchFailed: t("errors.gameLaunchFailed"),
            launchFromWrapper: t("errors.launchFromWrapper"),
            crossOverNotFound: t("errors.crossOverNotFound"),
          },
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
