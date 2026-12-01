import { useMutation } from "@tanstack/react-query";
import logger from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import { useSyncLogout } from "@/lib/sync/use-sync-auth";

/** Signs out of the saved server before saving `next`. A failed sign-out does not keep the user on that server. */
export const useChangeSyncServer = () => {
  const { mutateAsync: signOut } = useSyncLogout();
  return useMutation({
    mutationFn: async (next: string | null) => {
      const current = usePersistedStore.getState().syncServerUrl;
      if (current !== null && next !== current) {
        try {
          await signOut(current);
        } catch (error) {
          logger
            .withMetadata({ origin: current })
            .withError(error)
            .warn("Could not sign out of the sync server");
        }
      }
      usePersistedStore.getState().setSyncServerUrl(next);
    },
  });
};
