import { useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useGameRunningQuery } from "@/hooks/use-game-running";
import logger from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";

export const useCrosshairConfigReconciliation = () => {
  const queryClient = useQueryClient();
  const gamePath = usePersistedStore((state) => state.gamePath);
  const crosshairsEnabled = usePersistedStore(
    (state) => state.crosshairsEnabled,
  );

  const { data: gameRunning } = useGameRunningQuery(
    !!gamePath && !crosshairsEnabled,
  );

  useQuery({
    queryKey: ["disabled-crosshair-config-reconciliation", gamePath],
    queryFn: async () => {
      try {
        await invoke("disable_custom_crosshairs");
        await queryClient.invalidateQueries({
          queryKey: ["autoexec-config"],
        });
        logger.info("Reconciled disabled custom crosshair config");
        return true;
      } catch (error) {
        logger
          .withError(error)
          .error("Failed to reconcile disabled custom crosshair config");
        throw error;
      }
    },
    enabled: !!gamePath && !crosshairsEnabled && gameRunning === false,
    staleTime: Infinity,
    retry: false,
    meta: {
      skipGlobalErrorHandler: true,
    },
  });
};
