import { toast } from "@deadlock-mods/ui/components/sonner";
import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { type InvokeArgs, invoke } from "@tauri-apps/api/core";
import { useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";
import { create } from "zustand";
import { useGameRunningQuery } from "@/hooks/use-game-running";
import { useCompatibilityReview } from "@/components/providers/compatibility-review";
import { getErrorMessage } from "@/lib/errors";
import logger from "@/lib/logger";
import {
  mergeHealthChecks,
  type ModHealthCheckRequest,
} from "@/lib/mods/mod-health";
import {
  forcedBuildStorageKey,
  invalidateModHealth,
  modHealthQueryKey,
} from "@/lib/mods/mod-health-queries";
import { usePersistedStore } from "@/lib/store";
import type { FixModsResult } from "@/types/generated/FixModsResult";
import type { ModHealthCheck } from "@/types/generated/ModHealthCheck";
import type { ModHealthProgress } from "@/types/generated/ModHealthProgress";
import type { ModHealthReport } from "@/types/generated/ModHealthReport";
import type { RepairPlanProgress } from "@/types/generated/RepairPlanProgress";

const MOD_HEALTH_CHECK_KEY = ["mod-health-check"];
const MOD_COMPATIBILITY_MUTATION_KEY = ["mod-compatibility-mutation"];

export const useModHealthProgress = create<{
  progress: ModHealthProgress | null;
  setProgress: (progress: ModHealthProgress | null) => void;
}>()((set) => ({
  progress: null,
  setProgress: (progress) => set({ progress }),
}));

/** Latest `repair-plan-progress` event, cleared when a new plan build starts. */
export const useRepairPlanProgress = create<{
  progress: RepairPlanProgress | null;
  setProgress: (progress: RepairPlanProgress | null) => void;
}>()((set) => ({
  progress: null,
  setProgress: (progress) => set({ progress }),
}));

/** Invokes a command that builds a repair plan, clearing progress on start and settlement. */
export const invokeRepairPlan = async <T>(
  command: string,
  args: InvokeArgs,
): Promise<T> => {
  useRepairPlanProgress.getState().setProgress(null);
  try {
    return await invoke<T>(command, args);
  } finally {
    useRepairPlanProgress.getState().setProgress(null);
  }
};

export const useActiveProfileFolder = () =>
  usePersistedStore(
    (state) => state.profiles[state.activeProfileId]?.folderName ?? null,
  );

export const useModHealthReport = (profileFolder: string | null) => {
  const gamePath = usePersistedStore((state) => state.gamePath);
  return useQuery({
    queryKey: modHealthQueryKey(profileFolder),
    queryFn: () => invoke<ModHealthReport>("get_mod_health", { profileFolder }),
    enabled: !!gamePath,
    staleTime: 30_000,
    meta: { skipGlobalErrorHandler: true },
  });
};

export const useGameRunning = () => {
  const gamePath = usePersistedStore((state) => state.gamePath);
  const game = useGameRunningQuery(!!gamePath);
  return !!game.data;
};

export const useIsCheckingModHealth = () =>
  useIsMutating({ mutationKey: MOD_HEALTH_CHECK_KEY }) > 0;

const queuedChecks = new Map<string | null, ModHealthCheckRequest>();
const profilesToRefresh = new Set<string | null>();

/**
 * Checks mod health. With `refreshFixes` it also rebuilds the profile's repair
 * package once no check is left: a check can learn new game data, which would
 * make a package built beside it stale.
 */
export const useCheckModHealth = () => {
  const queryClient = useQueryClient();
  const { mutate: rebuildFixes } = useRefreshModFixes();
  const mutateRef = useRef<(input: ModHealthCheckRequest) => void>(() => {});
  const mutation = useMutation({
    mutationKey: MOD_HEALTH_CHECK_KEY,
    mutationFn: ({ profileFolder, modIds, force }: ModHealthCheckRequest) =>
      invoke<ModHealthCheck>("check_mod_health", {
        profileFolder,
        modIds,
        force,
      }),
    meta: { skipGlobalErrorHandler: true },
    onSuccess: ({ report, historyChanged }, { profileFolder, force }) => {
      queryClient.setQueryData(modHealthQueryKey(profileFolder), report);
      if (force && report.gameBuild !== null) {
        window.localStorage.setItem(
          forcedBuildStorageKey(profileFolder),
          String(report.gameBuild),
        );
      }
      // Every repair receipt digests the observed game data. Other profiles
      // rebuild when they next become active.
      if (historyChanged) {
        const { profiles, activeProfileId } = usePersistedStore.getState();
        profilesToRefresh.add(profiles[activeProfileId]?.folderName ?? null);
      }
    },
    onError: (error) => {
      logger.withError(error).error("Mod health check failed");
    },
    onSettled: () => {
      useModHealthProgress.getState().setProgress(null);
      const [next] = queuedChecks.values();
      if (next) {
        queuedChecks.delete(next.profileFolder);
        mutateRef.current(next);
        return;
      }
      const profileFolders = [...profilesToRefresh];
      profilesToRefresh.clear();
      for (const profileFolder of profileFolders) rebuildFixes(profileFolder);
    },
  });
  mutateRef.current = mutation.mutate;

  // One check runs at a time; requests made meanwhile merge into the next
  // one for their profile.
  return useCallback(
    ({
      profileFolder,
      modIds = null,
      force = false,
      refreshFixes = false,
    }: Partial<ModHealthCheckRequest> & {
      profileFolder: string | null;
      refreshFixes?: boolean;
    }) => {
      if (!usePersistedStore.getState().gamePath) return;
      if (refreshFixes) profilesToRefresh.add(profileFolder);
      const request = { profileFolder, modIds, force };
      if (queryClient.isMutating({ mutationKey: MOD_HEALTH_CHECK_KEY }) > 0) {
        queuedChecks.set(
          profileFolder,
          mergeHealthChecks(queuedChecks.get(profileFolder) ?? null, request),
        );
        return;
      }
      mutateRef.current(request);
    },
    [queryClient],
  );
};

// Library changes delete the repair package; rebuild it so the fixes survive
// a game started outside the manager.
const useRefreshModFixes = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (profileFolder: string | null) =>
      invoke<void>("refresh_mod_fixes", { profileFolder }),
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).warn("Could not rebuild the repair package");
    },
    onSettled: () => invalidateModHealth(queryClient),
  });
};

type FixModsOutcome = "applied" | "reviewed" | "cancelled";

export const fixMods = async (
  profileFolder: string | null,
  modIds: string[],
  review: (profileFolder: string | null) => Promise<boolean>,
): Promise<FixModsOutcome> => {
  const result = await invokeRepairPlan<FixModsResult>("fix_mods", {
    profileFolder,
    modIds,
  });
  if (result.status === "applied") return "applied";
  return (await review(profileFolder)) ? "reviewed" : "cancelled";
};

export const useFixMods = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const reviewCompatibility = useCompatibilityReview();

  return useMutation({
    mutationKey: MOD_COMPATIBILITY_MUTATION_KEY,
    mutationFn: ({
      profileFolder,
      modIds,
    }: {
      profileFolder: string | null;
      modIds: string[];
    }) =>
      fixMods(profileFolder, modIds, (folder) =>
        reviewCompatibility(folder, { launchAfterApply: false }),
      ),
    meta: { skipGlobalErrorHandler: true },
    onSuccess: (outcome, { modIds }) => {
      // The review dialog confirms its own apply, so only the direct path
      // needs a toast here.
      if (outcome === "applied") {
        toast.success(t("modHealth.fixedToast", { count: modIds.length }));
      }
    },
    onError: (error) => {
      logger.withError(error).error("Could not fix mods");
      toast.error(t("modHealth.fixFailed"), {
        description: getErrorMessage(error),
      });
    },
    onSettled: () => invalidateModHealth(queryClient),
  });
};

export const useRestoreOriginalFiles = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: MOD_COMPATIBILITY_MUTATION_KEY,
    mutationFn: ({
      profileFolder,
      modId,
    }: {
      profileFolder: string | null;
      modId: string;
      modName: string;
    }) =>
      invoke<void>("set_mod_compatibility_for_mod", {
        modId,
        enabled: false,
        profileFolder,
      }),
    meta: { skipGlobalErrorHandler: true },
    onSuccess: (_, { modName }) => {
      toast.success(t("modHealth.originalFilesToast", { name: modName }));
    },
    onError: (error) => {
      logger.withError(error).error("Could not switch a mod to its originals");
      toast.error(t("modHealth.originalFilesFailed"), {
        description: getErrorMessage(error),
      });
    },
    onSettled: () => invalidateModHealth(queryClient),
  });
};
