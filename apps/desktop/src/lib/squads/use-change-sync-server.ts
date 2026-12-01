import { useMutation } from "@tanstack/react-query";
import { usePersistedStore } from "@/lib/store";
import { useSquadsSignOut } from "./use-squads";

/** Signs out of the saved server and drops its cached squads before saving `next`. A failed sign-out does not keep the user on that server. */
export const useChangeSyncServer = () => {
  const signOut = useSquadsSignOut();
  return useMutation({
    mutationFn: async (next: string | null) => {
      const current = usePersistedStore.getState().syncServerUrl;
      if (current !== null && next !== current) {
        await signOut(current);
      }
      usePersistedStore.getState().setSyncServerUrl(next);
    },
  });
};
