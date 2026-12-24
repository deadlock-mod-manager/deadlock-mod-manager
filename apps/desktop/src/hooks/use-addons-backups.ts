import { toast } from "@deadlock-mods/ui/components/sonner";
import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { TFunction } from "i18next";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { reportResult } from "@/lib/report-result";
import { getErrorMessage } from "@/lib/errors";
import logger from "@/lib/logger";
import type { AddonsBackup } from "@/types/backup";

const BACKUPS_KEY = ["addons-backups"];
const CREATE_BACKUP_KEY = ["create-addons-backup"];
const CREATE_TOAST_ID = "create-addons-backup";
const PROGRESS_EVENT = "backup-progress";
const NO_BACKUPS: AddonsBackup[] = [];

interface BackupProgress {
  stage: "initializing" | "scanning" | "copying" | "finalizing" | "completed";
  progress: number;
}

const STAGE_LABELS = {
  initializing: "settings.backupProgressInitializing",
  scanning: "settings.backupProgressScanning",
  copying: "settings.backupProgressCopying",
  finalizing: "settings.backupProgressFinalizing",
  completed: "settings.backupProgressFinalizing",
} as const satisfies Record<BackupProgress["stage"], string>;

const createWithProgressToast = async (maxBackups: number, t: TFunction) => {
  const stopListening = await listen<BackupProgress>(
    PROGRESS_EVENT,
    ({ payload }) => {
      toast.loading(t("settings.creatingBackup"), {
        id: CREATE_TOAST_ID,
        description: t(STAGE_LABELS[payload.stage]),
        progress: payload.progress / 100,
      });
    },
  );
  try {
    return await invoke<AddonsBackup>("create_addons_backup", { maxBackups });
  } finally {
    stopListening();
  }
};

export const useAddonsBackups = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const reload = () => queryClient.invalidateQueries({ queryKey: BACKUPS_KEY });

  const list = useQuery({
    queryKey: BACKUPS_KEY,
    queryFn: () => invoke<AddonsBackup[]>("list_addons_backups"),
    retry: false,
    // The list shows its own error.
    meta: { skipGlobalErrorHandler: true },
  });

  // Updates and repairs make backups too.
  useEffect(() => {
    const unlisten = listen<BackupProgress>(PROGRESS_EVENT, ({ payload }) => {
      if (payload.stage === "completed")
        void queryClient.invalidateQueries({ queryKey: BACKUPS_KEY });
    });
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, [queryClient]);

  const create = useMutation({
    mutationKey: CREATE_BACKUP_KEY,
    meta: { skipGlobalErrorHandler: true },
    onMutate: () => {
      toast.loading(t("settings.creatingBackup"), { id: CREATE_TOAST_ID });
    },
    mutationFn: (maxBackups: number) => createWithProgressToast(maxBackups, t),
    onSuccess: (backup) => {
      logger.withMetadata({ backup }).info("Backup created");
      reportResult("success", t("settings.backupCreated"), {
        id: CREATE_TOAST_ID,
      });
    },
    onError: (error) => {
      logger.withError(error).error("Failed to create backup");
      reportResult("error", t("settings.backupCreationFailed"), {
        id: CREATE_TOAST_ID,
        description: getErrorMessage(error),
      });
    },
    onSettled: reload,
  });

  return {
    backups: list.data ?? NO_BACKUPS,
    isLoading: list.isPending,
    loadFailed: list.isError,
    reload,
    createBackup: create.mutate,
    // Counted app-wide, so leaving Settings and coming back can't start a second one.
    isCreating: useIsMutating({ mutationKey: CREATE_BACKUP_KEY }) > 0,
  };
};
