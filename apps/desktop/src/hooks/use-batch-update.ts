import { selectUpdateDownloads } from "@/lib/mods/update-download-selection";
import {
  nativeChoicesFit,
  nativeManualFileTree,
  nativeComponentDownloads,
} from "@/lib/mods/native-update-selection";
import type { ModDto } from "@deadlock-mods/shared";
import { analytics } from "@/lib/analytics";
import { failureOutcome } from "@/lib/analytics/client";
import { isTauriError } from "@/types/tauri";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DownloadProgressEvent } from "@/lib/download/manager";
import logger from "@/lib/logger";
import { getErrorMessage } from "@/lib/errors";
import { getBatchUpdateFailure } from "@/lib/mods/batch-update-failures";
import { applyDownloadProgress } from "@/lib/mods/batch-update-progress";
import {
  followBatchUpdate,
  notifyBatchUpdate,
  showBatchUpdateComplete,
  showBatchUpdateReview,
} from "@/lib/mods/batch-update-toast";
import { usePersistedStore } from "@/lib/store";
import { BatchUpdateResultSchema } from "@/lib/validation/batch-update";
import type { BackupMode } from "@/types/backup";
import type {
  BatchUpdateOutcome,
  PendingUpdateSelection,
} from "@/types/batch-update";
import type {
  BatchUpdateProgressEvent,
  ModDownloadItem,
  ModUpdateCandidate,
  ProfileImportMod,
  UpdatableMod,
} from "@/types/mods";
import { ModStatus } from "@/types/mods";
import { invokeGuarded, isGameRunningError } from "@/lib/game-guard";

export const backsUpUpdate = (mode: BackupMode, modCount: number) =>
  mode === "always" || (mode === "batch" && modCount > 1);

const getUpdateProgress = () =>
  usePersistedStore.getState().batchUpdateProgress;

const listenForUpdateProgress = async () => {
  const { setBatchUpdateProgress } = usePersistedStore.getState();
  const unlisteners = await Promise.all([
    listen<BatchUpdateProgressEvent>("batch-update-progress", (event) => {
      const previous = getUpdateProgress();
      if (!previous) return;
      const progress = event.payload;
      setBatchUpdateProgress({
        currentStep: progress.currentStep,
        modIds: previous.modIds,
        currentModId: progress.currentModId || undefined,
        currentMod: progress.currentModName || undefined,
        completedMods: progress.currentModIndex,
        totalMods: progress.totalMods,
        overallProgress: progress.overallProgress,
        isBackingUp: progress.currentStep === "backingUp",
        isDownloading: progress.currentStep === "downloading",
        isInstalling: progress.currentStep === "installing",
      });
    }),
    listen<{ progress: number }>("backup-progress", (event) => {
      const previous = getUpdateProgress();
      if (!previous?.isBackingUp) return;
      setBatchUpdateProgress({
        ...previous,
        backupPercentage: event.payload.progress,
      });
    }),
    listen<DownloadProgressEvent>("download-progress", (event) => {
      const previous = getUpdateProgress();
      const next = applyDownloadProgress(
        previous,
        event.payload.modId,
        event.payload.percentage,
      );
      if (next !== previous) setBatchUpdateProgress(next);
    }),
  ]);

  return () => {
    for (const unlisten of unlisteners) unlisten();
  };
};

/**
 * `dialogOpen` says whether the user can see the run. A run whose dialog is
 * closed reports in a toast instead.
 */
export const useBatchUpdate = (
  dialogOpen: boolean,
  initialSelections: PendingUpdateSelection[] = [],
) => {
  const [updatableMods, setUpdatableMods] = useState<UpdatableMod[]>([]);
  const [pendingSelections, setPendingSelections] = useState(initialSelections);
  const isDialogOpen = useRef(dialogOpen);
  const isMounted = useRef(false);
  const progressToast = useRef<ReturnType<typeof followBatchUpdate> | null>(
    null,
  );
  const { t } = useTranslation();
  const getActiveProfile = usePersistedStore((state) => state.getActiveProfile);
  const setInstalledVpks = usePersistedStore((state) => state.setInstalledVpks);
  const setStoreSelectedDownloads = usePersistedStore(
    (state) => state.setSelectedDownloads,
  );
  const updateModVpksAfterReorder = usePersistedStore(
    (state) => state.updateModVpksAfterReorder,
  );
  const backupMode = usePersistedStore((state) => state.backupMode);
  const maxBackupCount = usePersistedStore((state) => state.maxBackupCount);
  const updateProgress = usePersistedStore(
    (state) => state.batchUpdateProgress,
  );
  const setUpdateProgress = usePersistedStore(
    (state) => state.setBatchUpdateProgress,
  );

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  useEffect(() => {
    isDialogOpen.current = dialogOpen;
    progressToast.current?.sync();
    return () => {
      isDialogOpen.current = false;
      progressToast.current?.sync();
    };
  }, [dialogOpen]);

  const prepareUpdates = useCallback((updates: ModUpdateCandidate[]) => {
    const localMods = usePersistedStore.getState().localMods;
    const prepared = updates.map((update) => {
      const localMod = localMods.find(
        (m) => m.remoteId === update.mod.remoteId,
      );

      const selectedDownloads =
        update.nativeInstallation?.mode === "components"
          ? nativeComponentDownloads(
              update.nativeInstallation,
              localMod?.source?.componentIds ?? [],
              update.downloads,
            )
          : selectUpdateDownloads(update.downloads, localMod);

      const selectedFileTree = nativeManualFileTree(localMod, update.downloads);

      return {
        updatedAt: update.updatedAt,
        downloads: update.downloads,
        selectedDownloads,
        selectedFileTree,
        nativeInstallation: update.nativeInstallation,
        nativeSelectionRequired:
          !!update.nativeInstallation &&
          !nativeChoicesFit(
            update.nativeInstallation,
            localMod?.source?.componentIds ?? [],
          ),
        mod: update.mod.source
          ? {
              ...update.mod,
              source: {
                ...update.mod.source,
                componentIds: localMod?.source?.componentIds ?? [],
              },
            }
          : update.mod,
      };
    });

    setUpdatableMods((previous) => {
      if (prepared.length === 0 && previous.length === 0) return previous;
      return prepared.map((update) => {
        const existing = previous.find(
          (m) => m.mod.remoteId === update.mod.remoteId,
        );
        const keptDownloads = existing?.selectedDownloads.filter((selected) =>
          update.downloads.some((d) => d.url === selected.url),
        );
        return existing && keptDownloads?.length
          ? {
              ...update,
              selectedDownloads: keptDownloads,
              selectedFileTree: existing.selectedFileTree,
            }
          : update;
      });
    });
    return prepared;
  }, []);

  const confirmNativeChoices = (remoteId: string, componentIds: string[]) => {
    setUpdatableMods((previous) =>
      previous.map((update) => {
        if (
          update.mod.remoteId !== remoteId ||
          !update.mod.source ||
          !update.nativeInstallation
        )
          return update;
        const selectedDownloads = nativeComponentDownloads(
          update.nativeInstallation,
          componentIds,
          update.downloads,
        );
        return {
          ...update,
          mod: {
            ...update.mod,
            source: {
              ...update.mod.source,
              componentIds,
              artifactIds: selectedDownloads.flatMap((file) => {
                const id = file.url.split("/").pop();
                return id ? [decodeURIComponent(id)] : [];
              }),
            },
          },
          selectedDownloads,
          nativeSelectionRequired: false,
        };
      }),
    );
  };

  const setSelectedDownloads = (
    remoteId: string,
    downloads: ModDownloadItem[],
  ) => {
    setUpdatableMods((mods) =>
      mods.map((m) =>
        m.mod.remoteId === remoteId
          ? { ...m, selectedDownloads: downloads }
          : m,
      ),
    );
  };

  /** `selectionRequired` in the result lists every mod still waiting for a
   * VPK choice, including ones from earlier runs. */
  const executeBatchUpdate = async (
    targets: UpdatableMod[],
  ): Promise<BatchUpdateOutcome> => {
    const originalMods = usePersistedStore.getState().localMods;
    const previousStatuses = new Map(
      originalMods.map((mod) => [mod.remoteId, mod.status]),
    );
    // An update leaves each mod on or off as it was, whether it worked or not.
    const isOn = (mod: ModDto) =>
      previousStatuses.get(mod.remoteId) === ModStatus.Installed;
    const activeProfile = getActiveProfile();
    const profileFolder = activeProfile?.folderName ?? "";

    logger
      .withMetadata({
        modsCount: targets.length,
        profileFolder,
      })
      .info("Starting batch mod update");

    const stopListening = await listenForUpdateProgress();
    const attempt = analytics.start("mod_update", {
      mod_count: targets.length,
    });
    const targetMods = targets.map((target) => target.mod);
    const follower = followBatchUpdate(
      targetMods,
      () => isDialogOpen.current,
      t,
    );
    progressToast.current = follower;

    try {
      setUpdateProgress({
        currentStep: t("myMods.batchUpdate.updating"),
        modIds: targets.map((um) => um.mod.remoteId),
        completedMods: 0,
        totalMods: targets.length,
        overallProgress: 0,
        isDownloading: false,
        isInstalling: false,
      });

      const batchUpdateMods: ProfileImportMod[] = targets.map((um) => {
        const localMod = originalMods.find(
          (m) => m.remoteId === um.mod.remoteId,
        );
        return {
          enabled: localMod?.status === ModStatus.Installed,
          modId: um.mod.remoteId,
          sourceComponentIds: um.mod.source?.componentIds,
          installedSource: localMod?.source,
          modName: um.mod.name,
          downloadFiles: um.selectedDownloads.map((d) => ({
            url: d.url,
            name: d.name,
            size: d.size,
          })),
          fileTree: um.selectedFileTree,
          installedVpks: localMod?.installedVpks ?? [],
          installedFileTree: localMod?.installedFileTree,
          isMap: um.mod.isMap,
        };
      });

      const rawResult = await invokeGuarded("batch_update_mods", {
        mods: batchUpdateMods,
        profileFolder,
        // Mods sent back for a VPK choice were left untouched by the run that
        // already backed them up.
        skipBackup:
          !backsUpUpdate(backupMode, targets.length) ||
          targets.every((target) =>
            pendingSelections.some(
              (pending) => pending.modId === target.mod.remoteId,
            ),
          ),
        maxBackups: maxBackupCount,
        fileserverPreference: usePersistedStore.getState().fileserverPreference,
      });

      const result = BatchUpdateResultSchema.parse(rawResult);
      const activeProfileId = activeProfile?.id;

      if (result.vpkMappings && result.vpkMappings.length > 0) {
        updateModVpksAfterReorder(result.vpkMappings, activeProfileId);
      }

      for (const installedModInfo of result.installedMods) {
        const updatableMod = targets.find(
          (m) => m.mod.remoteId === installedModInfo.modId,
        );

        if (updatableMod) {
          setInstalledVpks(
            installedModInfo.modId,
            installedModInfo.installedVpks,
            installedModInfo.fileTree,
          );
          setStoreSelectedDownloads(
            installedModInfo.modId,
            updatableMod.selectedDownloads,
          );

          usePersistedStore
            .getState()
            .markModUpdated(
              installedModInfo.modId,
              activeProfileId,
              batchUpdateMods.find(
                (mod) => mod.modId === installedModInfo.modId,
              )?.enabled === false
                ? ModStatus.Downloaded
                : ModStatus.Installed,
              updatableMod.mod.filesUpdatedAt,
            );
          if (updatableMod.mod.source) {
            usePersistedStore.getState().setModSource(
              installedModInfo.modId,
              {
                ...updatableMod.mod.source,
                artifactIds: updatableMod.selectedDownloads.flatMap((file) => {
                  const id = file.url.split("/").pop();
                  return id ? [decodeURIComponent(id)] : [];
                }),
              },
              activeProfileId,
            );
          }
        }
      }

      const awaitingChoice = result.selectionRequired.length > 0;
      attempt.finish(
        result.failed.length === 0 && !awaitingChoice
          ? "completed"
          : result.succeeded.length > 0 || awaitingChoice
            ? "partial"
            : "failed",
        {
          updated_mod_count: result.succeeded.length,
          failed_mod_count: result.failed.length,
        },
      );
      const selectionRequired = [
        ...pendingSelections.filter(
          (pending) =>
            !targets.some((target) => target.mod.remoteId === pending.modId),
        ),
        // The dialog's list empties when it closes, so each pick keeps its target.
        ...result.selectionRequired.flatMap((pending) => {
          const target = targets.find(
            (um) => um.mod.remoteId === pending.modId,
          );
          return target ? [{ ...pending, target }] : [];
        }),
      ];
      setPendingSelections(selectionRequired);
      const outcome = { ...result, selectionRequired };
      notifyBatchUpdate({ targets, result: outcome }, undefined, t);
      // A page that is still there asks for the VPKs itself, open dialog or not.
      const unasked = isMounted.current ? [] : selectionRequired;
      if (result.failed.length > 0) {
        logger
          .withMetadata({
            failed: result.failed.length,
            succeeded: result.succeeded.length,
          })
          .warn("Some mods failed to update");
      }
      if (
        !isDialogOpen.current &&
        (result.failed.length > 0 || unasked.length > 0)
      ) {
        const review = {
          targets,
          result: { ...outcome, selectionRequired: unasked },
        };
        follower.finish(() =>
          showBatchUpdateReview(review, undefined, isOn, t),
        );
      } else if (result.failed.length === 0 && selectionRequired.length === 0) {
        follower.finish(() => showBatchUpdateComplete(targetMods, isOn, t));
      } else {
        follower.finish();
      }
      return outcome;
    } catch (error) {
      attempt.finish(
        failureOutcome(isTauriError(error) ? error.kind : undefined),
      );
      logger.withError(error).error("Batch mod update failed");
      if (isGameRunningError(error)) {
        follower.finish();
      } else {
        const { localMods, profiles } = usePersistedStore.getState();
        const failure = getBatchUpdateFailure(
          error,
          localMods,
          Object.values(profiles),
        );
        const review = { targets, failure };
        const message = getErrorMessage(error);
        notifyBatchUpdate(review, message, t);
        follower.finish(
          isDialogOpen.current
            ? undefined
            : () => showBatchUpdateReview(review, message, isOn, t),
        );
      }
      throw error;
    } finally {
      stopListening();
      progressToast.current = null;
      setUpdateProgress(null);
      // A failed update leaves the previous install in place, but the download
      // events already moved these mods to Downloading/Extracting.
      usePersistedStore
        .getState()
        .restoreInterruptedUpdates(
          new Set(targets.map((um) => um.mod.remoteId)),
          activeProfile?.id,
          previousStatuses,
        );
    }
  };

  /** Returns how many mods still wait for a VPK choice. */
  const dismissSelection = (modId: string): number => {
    const pending = pendingSelections.find((p) => p.modId === modId);
    const remaining = pendingSelections.filter((p) => p.modId !== modId);
    setPendingSelections(remaining);
    if (pending) {
      toast.info(
        t("myMods.batchUpdate.selectionCanceled", { name: pending.modName }),
      );
    }
    return remaining.length;
  };

  return {
    updatableMods,
    setSelectedDownloads,
    prepareUpdates,
    executeBatchUpdate,
    updateProgress,
    pendingSelections,
    dismissSelection,
    confirmNativeChoices,
  };
};
