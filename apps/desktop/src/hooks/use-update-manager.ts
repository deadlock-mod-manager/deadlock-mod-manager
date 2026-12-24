import { toast } from "@deadlock-mods/ui/components/sonner";
import {
  useIsMutating,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { relaunch } from "@tauri-apps/plugin-process";
import type { DownloadEvent } from "@tauri-apps/plugin-updater";
import { useRef, useState } from "react";
import { analytics } from "@/lib/analytics";
import {
  showAppUpdateError,
  showAppUpdateProgress,
  showAppUpdateRestart,
} from "@/lib/app-update-notifications";
import {
  type AppUpdate,
  checkForAppUpdates,
  installAppUpdate,
} from "@/lib/app-updates";
import { APP_UPDATE_TOAST_ID } from "@/lib/constants";
import { createLogger } from "@/lib/logger";
import { isFlatpak } from "@/lib/tauri-commands";
import type { AppUpdateProgress, AppUpdateSurface } from "@/types/app-update";
import { useFlatpakUpdate } from "./use-flatpak-update";

const logger = createLogger("update-manager");

const INSTALL_MUTATION_KEY = ["app-updates", "install"] as const;

/** Reports whole percents, because the server sends thousands of chunks. */
const followDownload = (report: (progress: AppUpdateProgress) => void) => {
  let size = 0;
  let downloaded = 0;
  let share: number | undefined;
  return (event: DownloadEvent) => {
    switch (event.event) {
      case "Started":
        size = event.data.contentLength ?? 0;
        break;
      case "Progress": {
        downloaded += event.data.chunkLength;
        if (size === 0) return;
        const next = Math.min(Math.floor((downloaded / size) * 100), 100) / 100;
        if (next === share) return;
        share = next;
        report({ step: "downloading", share });
        break;
      }
      case "Finished":
        report({ step: "installing", share });
        break;
    }
  };
};

/**
 * Checks for and installs app updates, one install at a time across the app.
 * A failed install is always reported in the update toast.
 */
const useUpdateManager = (surface: AppUpdateSurface = "dialog") => {
  const queryClient = useQueryClient();
  const { installFlatpakUpdate } = useFlatpakUpdate();
  const [update, setUpdate] = useState<AppUpdate | null>(null);
  const [progress, setProgress] = useState<AppUpdateProgress>({
    step: "downloading",
  });
  const latestProgress = useRef(progress);
  const reportsInToast = useRef(false);

  const report = (next: AppUpdateProgress) => {
    latestProgress.current = next;
    setProgress(next);
    if (reportsInToast.current) showAppUpdateProgress(next);
  };

  const { mutateAsync: checkForUpdates } = useMutation({
    mutationFn: () => checkForAppUpdates(),
    onMutate: () => setUpdate(null),
    onSuccess: setUpdate,
    meta: { skipGlobalErrorHandler: true },
  });

  const {
    mutate: startInstall,
    mutateAsync: install,
    isPending: isDownloading,
  } = useMutation({
    mutationKey: INSTALL_MUTATION_KEY,
    meta: { skipGlobalErrorHandler: true },
    mutationFn: async (available: AppUpdate) => {
      const attempt = analytics.start("app_update", {
        target_version: available.version,
        entry_point: surface === "toast" ? "update_button" : "update_dialog",
      });
      reportsInToast.current = surface === "toast";
      if (surface === "dialog") toast.dismiss(APP_UPDATE_TOAST_ID);
      report({ step: "downloading" });

      let flatpak = false;
      try {
        flatpak = await isFlatpak();
        await installAppUpdate(
          available,
          followDownload(report),
          flatpak
            ? () => installFlatpakUpdate(available.downloadUrl)
            : undefined,
        );
        attempt.finish("completed");
      } catch (error) {
        attempt.finish("failed");
        throw error;
      }

      // The Flatpak installer restarts the app itself.
      if (flatpak) return;
      try {
        await relaunch();
      } catch (error) {
        logger.withError(error).error("Failed to restart after an update");
        showAppUpdateRestart();
      }
    },
    onError: showAppUpdateError,
  });

  const isInstallRunning = () =>
    queryClient.isMutating({ mutationKey: INSTALL_MUTATION_KEY }) > 0;

  const updateAndRelaunch = async (available = update) => {
    if (!available || isInstallRunning()) return;
    await install(available);
  };

  const startUpdate = (available: AppUpdate) => {
    if (!isInstallRunning()) startInstall(available);
  };

  /** For a dialog closed during the download, which goes on without it. */
  const continueInToast = () => {
    reportsInToast.current = true;
    showAppUpdateProgress(latestProgress.current);
  };

  const reset = () => {
    setUpdate(null);
    setProgress({ step: "downloading" });
  };

  return {
    update,
    checkForUpdates,
    updateAndRelaunch,
    startUpdate,
    continueInToast,
    isInstallRunning,
    isInstalling: useIsMutating({ mutationKey: INSTALL_MUTATION_KEY }) > 0,
    isDownloading,
    downloadProgress: Math.round((progress.share ?? 0) * 100),
    reset,
  };
};

export default useUpdateManager;
