import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { checkModUpdates } from "@/lib/api-client";
import {
  REFETCH_INTERVAL_MOD_UPDATES,
  STALE_TIME_API,
} from "@/lib/query-constants";
import { usePersistedStore } from "@/lib/store";
import { selectModsToCheck } from "@/lib/mods/mods-to-check";
import {
  canCheckModUpdates,
  isModUpdateSkipped,
  availableModUpdates,
} from "@/lib/mods/mod-updates";
import { type LocalMod } from "@/types/mods";

type CheckUpdatesData = Awaited<ReturnType<typeof checkModUpdates>>;

type ModUpdate = CheckUpdatesData["updates"][number];

// Grouped once per result so each card looks its mod up instead of scanning every update.
const updatesByRemoteId = new WeakMap<
  CheckUpdatesData,
  Map<string, ModUpdate[]>
>();

const getUpdatesByRemoteId = (data: CheckUpdatesData) => {
  let byId = updatesByRemoteId.get(data);
  if (!byId) {
    byId = new Map();
    for (const update of data.updates) {
      const forMod = byId.get(update.mod.remoteId);
      if (forMod) forMod.push(update);
      else byId.set(update.mod.remoteId, [update]);
    }
    updatesByRemoteId.set(data, byId);
  }
  return byId;
};

const useModUpdatesQuery = () => {
  const { mods, revision } = usePersistedStore(selectModsToCheck);

  return useQuery({
    queryKey: ["check-mod-updates", revision],
    queryFn: () => checkModUpdates(mods),
    enabled: mods.length > 0,
    staleTime: STALE_TIME_API,
    refetchInterval: REFETCH_INTERVAL_MOD_UPDATES,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    meta: { errorTitleKey: "myMods.checkForUpdatesError" },
  });
};

export const useModHasUpdate = (localMod: LocalMod | undefined) => {
  const { data } = useModUpdatesQuery();
  if (!data || !localMod || !canCheckModUpdates(localMod)) return false;
  return (
    getUpdatesByRemoteId(data)
      .get(localMod.remoteId)
      ?.some((update) => !isModUpdateSkipped(update, localMod)) ?? false
  );
};

export const useCheckUpdates = (options?: {
  onSuccess?: (data: CheckUpdatesData) => void;
}) => {
  const localMods = usePersistedStore((state) => state.localMods);
  const query = useModUpdatesQuery();

  const updatableMods = useMemo(
    () => availableModUpdates(query.data?.updates ?? [], localMods),
    [query.data, localMods],
  );

  const refetch = useCallback(async () => {
    const result = await query.refetch();
    if (!result.isError && result.data && options?.onSuccess) {
      options.onSuccess({
        ...result.data,
        updates: availableModUpdates(
          result.data.updates,
          usePersistedStore.getState().localMods,
        ),
      });
    }
    return result;
  }, [query.refetch, options?.onSuccess]);

  return {
    updatableMods,
    updatableCount: updatableMods.length,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch,
  };
};
