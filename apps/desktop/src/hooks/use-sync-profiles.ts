import { useQuery } from "@tanstack/react-query";
import { usePersistedStore } from "@/lib/store";

export const useSyncProfiles = (enabled = true) => {
  const syncProfilesWithFilesystem = usePersistedStore(
    (state) => state.syncProfilesWithFilesystem,
  );
  // A fallback switch started by this scan must not trigger another scan.
  const waitingForSwitch = usePersistedStore(
    (state) => state.isSwitching && !state.isSyncingProfiles,
  );

  return useQuery({
    queryKey: ["sync-profiles"],
    queryFn: syncProfilesWithFilesystem,
    enabled: enabled && !waitingForSwitch,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: true,
    refetchOnWindowFocus: false,
  });
};
