import { toast } from "@deadlock-mods/ui/components/sonner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useActiveProfileFolder } from "@/hooks/use-mod-health";
import { getErrorMessage } from "@/lib/errors";
import logger from "@/lib/logger";
import {
  conflictStatusByMod,
  enabledModsSignature,
  groupConflicts,
  orderWithWinner,
} from "@/lib/mods/conflicts";
import { usePersistedStore } from "@/lib/store";
import type { ConflictIgnoreAction } from "@/types/generated/ConflictIgnoreAction";
import type { ProfileConflicts } from "@/types/generated/ProfileConflicts";

const PROFILE_CONFLICTS_QUERY_KEY = ["profile-conflicts"] as const;

export const useProfileConflicts = ({
  enabled = true,
}: { enabled?: boolean } = {}) => {
  const profileFolder = useActiveProfileFolder();
  const localMods = usePersistedStore((state) => state.localMods);
  const signature = useMemo(() => enabledModsSignature(localMods), [localMods]);

  const query = useQuery({
    queryKey: [...PROFILE_CONFLICTS_QUERY_KEY, profileFolder, signature],
    queryFn: () =>
      invoke<ProfileConflicts>("get_profile_conflicts", { profileFolder }),
    enabled,
    placeholderData: (previous) => previous,
    refetchOnWindowFocus: false,
  });

  const conflicts = query.data?.conflicts;
  const groups = useMemo(() => groupConflicts(conflicts ?? []), [conflicts]);
  const statusByMod = useMemo(() => conflictStatusByMod(groups), [groups]);

  return { ...query, groups, statusByMod };
};

type ConflictIgnoreRequest = {
  actions: ConflictIgnoreAction[];
  /** The row that asked, so it can show a failure. */
  source: string;
};

export const useConflictIgnore = () => {
  const queryClient = useQueryClient();
  const profileFolder = useActiveProfileFolder();

  const ignore = useMutation({
    mutationFn: ({ actions }: ConflictIgnoreRequest) =>
      invoke("update_conflict_ignores", { profileFolder, actions }),
    meta: { skipGlobalErrorHandler: true },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: PROFILE_CONFLICTS_QUERY_KEY }),
    onError: (error) => {
      logger.withError(error).error("Failed to update the ignored conflicts");
    },
  });

  return {
    ignore: ignore.mutate,
    isPending: ignore.isPending,
    errorFor: (source: string) =>
      ignore.isError && ignore.variables.source === source
        ? getErrorMessage(ignore.error)
        : undefined,
  };
};

/** Reorders the profile so one mod loads right before another and wins their shared files. */
export const useMakeConflictWinner = () => {
  const { t } = useTranslation();
  const getOrderedMods = usePersistedStore((state) => state.getOrderedMods);
  const reorderMods = usePersistedStore((state) => state.reorderMods);
  const updateModVpksAfterReorder = usePersistedStore(
    (state) => state.updateModVpksAfterReorder,
  );
  const profileFolder = useActiveProfileFolder();

  return useMutation({
    mutationFn: async ({
      newWinner,
      currentWinner,
    }: {
      newWinner: string;
      currentWinner: string;
    }) => {
      const orderedMods = getOrderedMods();
      const order = orderWithWinner(
        orderedMods.map((mod) => mod.remoteId),
        newWinner,
        currentWinner,
      );
      const modsById = new Map(orderedMods.map((mod) => [mod.remoteId, mod]));
      const modOrderData = order.map((remoteId, index) => [
        remoteId,
        modsById.get(remoteId)?.installedVpks ?? [],
        index,
      ]);
      const mappings = await invoke<Array<[string, string[]]>>(
        "reorder_mods_by_remote_id",
        { modOrderData, profileFolder },
      );
      reorderMods(order);
      updateModVpksAfterReorder(mappings);
    },
    meta: { skipGlobalErrorHandler: true },
    onSuccess: (_, { newWinner }) =>
      toast.success(
        t("conflicts.loadedFirst", {
          mod:
            getOrderedMods().find((mod) => mod.remoteId === newWinner)?.name ??
            newWinner,
        }),
      ),
    onError: (error) =>
      toast.error(t("modOrdering.orderSaveFailed"), {
        description: getErrorMessage(error),
      }),
  });
};
