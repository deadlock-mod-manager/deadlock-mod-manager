import { toast } from "@deadlock-mods/ui/components/sonner";
import { useMutation } from "@tanstack/react-query";
import { useShownRef } from "@/hooks/use-shown-ref";
import i18n from "@/lib/i18n";
import { createLogger } from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import { leaveSyncServer } from "./leave-sync-server";
import { clearRemoteGameStatus } from "./use-publish-game-status";
import { clearRemoteLoadout } from "./use-publish-loadout";
import { clearRemoteMains } from "./use-publish-mains";
import { useSquadsSignOut } from "./use-squads";

const logger = createLogger("squads");

/** Leaves the saved server (skins, status and mains cleared there, then signed out) before saving `next`. With `showsError`, the caller shows a failure while it is mounted. */
export const useChangeSyncServer = ({ showsError = false } = {}) => {
  const signOut = useSquadsSignOut();
  const shownRef = useShownRef();
  return useMutation({
    meta: { skipGlobalErrorHandler: showsError },
    mutationFn: async (next: string | null) => {
      const current = usePersistedStore.getState().syncServerUrl;
      if (current !== null && next !== current) {
        await leaveSyncServer(current, {
          clearLoadout: clearRemoteLoadout,
          clearStatus: clearRemoteGameStatus,
          clearMains: clearRemoteMains,
          signOut,
        });
      }
      usePersistedStore.getState().setSyncServerUrl(next);
    },
    onError: (error) => {
      if (!showsError) return;
      logger.withError(error).error("Failed to change the sync server");
      if (shownRef.current) return;
      toast.error(i18n.t("friends.errors.unavailable"));
    },
  });
};
