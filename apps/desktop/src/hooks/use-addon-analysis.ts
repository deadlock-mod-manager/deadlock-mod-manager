import { toast } from "@deadlock-mods/ui/components/sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAnalyticsContext } from "@/contexts/analytics-context";
import { getMod, getModDownloads } from "@/lib/api-client";
import {
  buildAnalyzedFileTree,
  canBelongToIdentifiedMod,
  isRecordedInManifest,
  isUnrecordedLeftover,
  needsAnalysisReview,
} from "@/lib/mods/analyzed-files";
import { notifyRemovedMods } from "@/lib/mods/missing-vpks";
import { invalidateModHealth } from "@/lib/mods/mod-health-queries";
import {
  ANALYSIS_TOAST_ID,
  analyzeWithProgressToast,
} from "@/lib/mods/addon-analysis-toast";
import logger from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import type { AnalysisTarget } from "@/lib/store/slices/mods";
import type { ModDownloadItem } from "@/types/mods";
import { getErrorMessage } from "@/lib/errors";
import type { ProfileId } from "@/types/profiles";

export const useAddonAnalysis = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { analytics } = useAnalyticsContext();
  const getActiveProfile = usePersistedStore((state) => state.getActiveProfile);
  const [analysisStartTime, setAnalysisStartTime] = useState<number | null>(
    null,
  );
  const analysisResult = usePersistedStore((state) => state.analysisResult);
  const dialogOpen = usePersistedStore((state) => state.analysisDialogOpen);
  const setAnalysisResult = usePersistedStore(
    (state) => state.setAnalysisResult,
  );
  const analysisTarget = usePersistedStore((state) => state.analysisTarget);
  const setAnalysisTarget = usePersistedStore(
    (state) => state.setAnalysisTarget,
  );
  // The target this hook's run published, so a newer analysis isn't touched.
  const publishedTarget = useRef<AnalysisTarget | null>(null);
  const setDialogOpen = usePersistedStore(
    (state) => state.setAnalysisDialogOpen,
  );
  const clearAnalysisDialog = usePersistedStore(
    (state) => state.clearAnalysisDialog,
  );

  const addIdentifiedLocalMod = usePersistedStore(
    (state) => state.addIdentifiedLocalMod,
  );
  const setInstalledVpks = usePersistedStore((state) => state.setInstalledVpks);

  const { mutate: analyzeAddons, isPending } = useMutation({
    meta: { skipGlobalErrorHandler: true },
    mutationFn: async ({
      profileFolder,
    }: {
      profileFolder: string | null;
      profileId: ProfileId | undefined;
    }) => {
      // Bring back the mods the profile's manifest still records, as startup
      // does. After Clear Mods State the library is empty, but every file DMM
      // installed is still assigned to its mod there.
      notifyRemovedMods(
        await usePersistedStore.getState().restoreModsFromManifest(),
      );
      // Reconciliation restores the profile active when it ran. If that is no
      // longer the one being analyzed, its files were never restored.
      if ((getActiveProfile()?.folderName ?? null) !== profileFolder) {
        logger
          .withMetadata({ profileFolder })
          .info("Skipped addon analysis: the active profile changed");
        return null;
      }
      return analyzeWithProgressToast(profileFolder, t);
    },
    onSuccess: async (data, { profileFolder, profileId }) => {
      if (!data) {
        toast.dismiss(ANALYSIS_TOAST_ID);
        return;
      }
      setAnalysisResult(data);
      const target = { profileFolder, registering: true };
      publishedTarget.current = target;
      setAnalysisTarget(target);

      // Taken after manifest reconciliation and before anything is registered,
      // so mods added below can't change which files count as leftovers.
      const libraryIds = new Set(
        (profileId
          ? usePersistedStore.getState().profiles[profileId]?.mods
          : undefined
        )?.map((mod) => mod.remoteId),
      );
      const shouldShowDialog = needsAnalysisReview(data, libraryIds);
      setDialogOpen(shouldShowDialog);

      // Group addons by remoteId so multi-VPK mods are processed together
      let processedIdentifiedCount = 0;
      const registrationErrors: string[] = [];

      const modGroups = new Map<string, typeof data.addons>();
      for (const addon of data.addons) {
        if (
          addon.remoteId &&
          !isUnrecordedLeftover(addon, libraryIds) &&
          canBelongToIdentifiedMod(addon)
        ) {
          const existing = modGroups.get(addon.remoteId) ?? [];
          existing.push(addon);
          modGroups.set(addon.remoteId, existing);
        }
      }

      const inLibrary = (remoteId: string) =>
        (profileId
          ? usePersistedStore.getState().profiles[profileId]?.mods
          : undefined
        )?.some((mod) => mod.remoteId === remoteId) ?? false;

      for (const [remoteId, groupAddons] of modGroups) {
        if (isRecordedInManifest(remoteId, groupAddons)) {
          if (inLibrary(remoteId)) {
            processedIdentifiedCount++;
            continue;
          }
          // Reconciliation drops its restore when the library changed meanwhile
          // (switching profiles and back, a download finishing).
          registrationErrors.push(
            t("addons.registrationErrorDetail", {
              modName: remoteId,
              error: t("addons.restoreFromRecordsInterrupted"),
            }),
          );
          continue;
        }
        // Only files the game loads become the mod's enabled files; its
        // disabled `<id>_` files (parked copies, unselected variants) stay
        // out.
        const activeAddons = groupAddons.filter(
          (addon) => addon.hasEnabledVpkName,
        );
        const hasMatchInfo = activeAddons.some((a) => a.matchInfo);
        // A name-only match registers nothing, and the library already has
        // the mod, so its details would be discarded.
        if (!hasMatchInfo && inLibrary(remoteId)) continue;
        try {
          // Neither page needs the other, so both load at once; mods are
          // still registered one at a time.
          const [details, files] = await Promise.allSettled([
            getMod(remoteId),
            activeAddons.some((addon) => addon.matchInfo?.fileId)
              ? getModDownloads(remoteId)
              : undefined,
          ]);
          if (details.status === "rejected") throw details.reason;
          const modDetails = details.value;
          const vpkFileNames = activeAddons.map((a) => a.fileName);

          if (hasMatchInfo) {
            let downloads: ModDownloadItem[] = [];
            if (files.status === "fulfilled") {
              downloads = files.value?.downloads ?? [];
            } else {
              logger
                .withMetadata({ remoteId })
                .withError(files.reason)
                .warn("Unable to resolve detected addon archives");
            }
            const previous = usePersistedStore
              .getState()
              .localMods.find((mod) => mod.remoteId === remoteId);
            const fileTree = buildAnalyzedFileTree(
              remoteId,
              activeAddons.map((addon) => ({
                fileName: addon.fileName,
                matchInfo: addon.matchInfo,
                size: addon.vpkParsed.fingerprint.fileSize,
              })),
              downloads,
              previous?.installedFileTree,
            );
            const registration = await invoke<{
              replacedModIds: string[];
              installOrder: number | null;
            }>("register_analyzed_mod", {
              modId: remoteId,
              modName: modDetails.name,
              installedVpks: vpkFileNames,
              originalVpkNames: fileTree.files
                .filter((file) => file.is_selected)
                .map((file) => file.name),
              installedPaths: activeAddons.map((addon) => addon.filePath),
              profileFolder,
            });
            const store = usePersistedStore.getState();
            const profileGroups = profileId
              ? (store.profiles[profileId]?.modGroups ?? [])
              : [];
            const libraryGroup =
              profileGroups.find((group) => group.modIds.includes(remoteId)) ??
              profileGroups.find((group) =>
                group.modIds.some((id) =>
                  registration.replacedModIds.includes(id),
                ),
              );
            for (const alias of registration.replacedModIds) {
              store.removeMod(alias, profileId);
            }
            if ((getActiveProfile()?.folderName ?? null) === profileFolder) {
              addIdentifiedLocalMod(modDetails, activeAddons[0].filePath);
              setInstalledVpks(remoteId, vpkFileNames, fileTree);
              if (downloads.length > 0)
                store.setModDownloads(remoteId, downloads);
              store.setModEnabledInCurrentProfile(remoteId, true);
              if (registration.installOrder !== null) {
                store.setModOrder(remoteId, registration.installOrder);
              }
              if (profileId && libraryGroup) {
                store.assignModsToGroup(profileId, [remoteId], libraryGroup.id);
              }
            }
            processedIdentifiedCount++;
          } else if (
            (getActiveProfile()?.folderName ?? null) === profileFolder
          ) {
            addIdentifiedLocalMod(modDetails, "", false);
          }
        } catch (error) {
          const modName = groupAddons[0].matchInfo?.modName ?? remoteId;
          registrationErrors.push(
            t("addons.registrationErrorDetail", {
              modName,
              error: getErrorMessage(error),
            }),
          );
          logger
            .withMetadata({ remoteId })
            .withError(error)
            .error("Failed to register analyzed addon");
        }
      }

      if (registrationErrors.length > 0) {
        setAnalysisResult({
          ...data,
          errors: [...data.errors, ...registrationErrors],
        });
        setDialogOpen(true);
      }

      await invalidateModHealth(queryClient);

      const durationSeconds = analysisStartTime
        ? (Date.now() - analysisStartTime) / 1000
        : 0;

      const totalIdentifiedCount = data.addons.filter(
        (addon) => addon.remoteId && addon.matchInfo,
      ).length;

      analytics.trackAddonAnalysisCompleted(
        data.totalCount,
        totalIdentifiedCount,
        durationSeconds,
      );

      if (data.errors.length > 0 || registrationErrors.length > 0) {
        toast.warning(
          t("addons.analysisWarning", {
            count: data.totalCount,
            errors: data.errors.length + registrationErrors.length,
          }),
          { id: ANALYSIS_TOAST_ID },
        );
      } else {
        // Show different messages based on what happened
        if (processedIdentifiedCount > 0 && shouldShowDialog) {
          // Some identified, some need attention
          toast.success(
            t("addons.analysisSuccessWithIdentified", {
              count: data.totalCount,
              identified: processedIdentifiedCount,
            }),
            { id: ANALYSIS_TOAST_ID },
          );
        } else if (processedIdentifiedCount > 0 && !shouldShowDialog) {
          // All identified successfully
          toast.success(
            t("addons.analysisSuccessAllIdentified", {
              count: data.totalCount,
              identified: processedIdentifiedCount,
            }),
            { id: ANALYSIS_TOAST_ID },
          );
        } else {
          // No identification, but no errors
          toast.success(
            t("addons.analysisSuccess", { count: data.totalCount }),
            { id: ANALYSIS_TOAST_ID },
          );
        }
      }
    },
    onSettled: () => {
      const target = publishedTarget.current;
      publishedTarget.current = null;
      if (target && usePersistedStore.getState().analysisTarget === target)
        setAnalysisTarget({ ...target, registering: false });
    },
    onError: (error) => {
      logger.withError(error).error("Failed to analyze addons");
      toast.error(t("addons.analysisError"), {
        id: ANALYSIS_TOAST_ID,
        description: getErrorMessage(error),
      });
    },
  });

  const startAnalysis = () => {
    setAnalysisStartTime(Date.now());

    toast.loading(t("addons.analyzingLocal"), {
      id: ANALYSIS_TOAST_ID,
      description: t("progress.pleaseWait"),
    });
    clearAnalysisDialog();

    analytics.trackAddonAnalysisStarted(0);

    const activeProfile = getActiveProfile();
    const profileFolder = activeProfile?.folderName ?? null;

    analyzeAddons({ profileFolder, profileId: activeProfile?.id });
  };

  // Create a safe setDialogOpen that clears analysis when closing
  const safeSetDialogOpen = (open: boolean) => {
    if (!open) {
      // Clear both dialog and analysis result when dialog is explicitly closed
      clearAnalysisDialog();
    } else {
      setDialogOpen(open);
    }
  };

  return {
    analysisResult,
    analysisTarget,
    dialogOpen,
    setDialogOpen: safeSetDialogOpen,
    isPending,
    startAnalysis,
  };
};
