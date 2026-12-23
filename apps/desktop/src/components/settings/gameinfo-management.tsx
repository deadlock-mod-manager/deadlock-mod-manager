import { Badge } from "@deadlock-mods/ui/components/badge";
import { Button } from "@deadlock-mods/ui/components/button";
import { Skeleton } from "@deadlock-mods/ui/components/skeleton";
import { toast } from "@deadlock-mods/ui/components/sonner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import {
  AlertTriangle,
  CheckCircle,
  Database,
  Edit,
  FileCheck,
  RefreshCcw,
  RotateCcw,
  Shield,
} from "@deadlock-mods/ui/icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useConfirm } from "@/components/providers/alert-dialog";
import { InlineMessage } from "@/components/shared/inline-message";
import { getErrorMessage } from "@/lib/errors";
import { STALE_TIME_POLL } from "@/lib/query-constants";
import { invokeGuarded, isGameRunningError } from "@/lib/game-guard";
import { refreshGameinfoState } from "@/lib/gameinfo-reset";
import logger from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import { resetToVanilla } from "@/lib/tauri-commands";

type GameInfoStatus = {
  current_hash: string;
  is_modified_by_mod_manager: boolean;
  is_modified_externally: boolean;
  backup_exists: boolean;
  backup_valid: boolean;
  syntax_valid: boolean;
  has_mod_paths: boolean;
};

const getBackupStatusItem = (
  status: GameInfoStatus,
  t: (key: string) => string,
) => {
  const getBackupValue = (): string => {
    if (!status.backup_exists) {
      return t("status.none");
    }
    return status.backup_valid ? t("status.valid") : t("status.invalid");
  };

  const getBackupColor = (): "success" | "warning" | "secondary" => {
    if (!status.backup_exists) {
      return "secondary";
    }
    return status.backup_valid ? "success" : "warning";
  };

  return {
    label: t("settings.backup"),
    tooltip: t("settings.backupTooltip"),
    value: getBackupValue(),
    color: getBackupColor(),
    icon: status.backup_exists ? Shield : Database,
  };
};

const getModificationsStatusItem = (
  status: GameInfoStatus,
  t: (key: string) => string,
) => {
  const getModificationsValue = (): string => {
    if (status.is_modified_by_mod_manager) {
      return t("settings.modManager");
    }
    if (status.is_modified_externally) {
      return t("settings.external");
    }
    return t("status.none");
  };

  const getModificationsColor = (): "default" | "warning" | "success" => {
    if (status.is_modified_by_mod_manager) {
      return "default";
    }
    if (status.is_modified_externally) {
      return "warning";
    }
    return "success";
  };

  return {
    label: t("settings.modifications"),
    tooltip: t("settings.modificationsTooltip"),
    value: getModificationsValue(),
    color: getModificationsColor(),
    icon: status.has_mod_paths ? FileCheck : CheckCircle,
  };
};

const GameInfoManagement = () => {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const [isOperating, setIsOperating] = useState(false);
  const queryClient = useQueryClient();
  const reset = useMutation({
    mutationFn: resetToVanilla,
    meta: { skipGlobalErrorHandler: true },
    onSuccess: async (source) => {
      await refreshGameinfoState(
        queryClient,
        usePersistedStore.getState().setLastLaunchVanilla,
      );
      toast.success(
        t(
          source === "backup"
            ? "game.resetBackupRestored"
            : "game.resetSuccess",
        ),
      );
    },
    onError: (error) => {
      if (isGameRunningError(error)) return;
      toast.error(t("game.resetFailed"), {
        description: getErrorMessage(error),
      });
    },
  });

  const { data: status, refetch } = useQuery<GameInfoStatus>({
    queryKey: ["gameinfo-status"],
    queryFn: () => invoke("get_gameinfo_status"),
    staleTime: STALE_TIME_POLL,
    refetchInterval: 5000,
  });

  const validate = useMutation({
    mutationFn: async (expectedVanilla: boolean) => {
      await invoke("validate_gameinfo_patch", { expectedVanilla });
      await refetch();
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).warn("gameinfo.gi validation failed");
    },
  });
  const operating = isOperating || reset.isPending || validate.isPending;

  const statusInfo = useMemo(() => {
    if (!status) {
      return null;
    }

    const items = [
      {
        label: t("settings.syntax"),
        tooltip: t("settings.syntaxTooltip"),
        value: status.syntax_valid ? t("status.valid") : t("status.invalid"),
        color: status.syntax_valid ? "success" : "destructive",
        icon: status.syntax_valid ? CheckCircle : AlertTriangle,
      },
      getBackupStatusItem(status, t),
      getModificationsStatusItem(status, t),
    ];

    return items;
  }, [status, t]);

  const handleBackupGameInfo = async () => {
    try {
      setIsOperating(true);
      await invoke("backup_gameinfo");
      await refetch();
    } catch (error) {
      toast.error(t("game.backupFailed"), {
        description: getErrorMessage(error),
      });
    } finally {
      setIsOperating(false);
    }
  };

  const handleRestoreBackup = async () => {
    if (!(await confirm(t("game.confirmRestore")))) {
      return;
    }

    try {
      setIsOperating(true);
      validate.reset();
      await invokeGuarded("restore_gameinfo_backup");
      await refetch();
      toast.success(t("game.restoreSuccess"));
    } catch (error) {
      if (isGameRunningError(error)) return;
      toast.error(t("game.restoreFailed"), {
        description: getErrorMessage(error),
      });
    } finally {
      setIsOperating(false);
    }
  };

  const handleResetToVanilla = async () => {
    if (!(await confirm(t("game.confirmReset")))) {
      return;
    }

    validate.reset();
    reset.mutate();
  };

  const handleOpenEditor = async () => {
    validate.reset();
    try {
      setIsOperating(true);
      await invoke("open_gameinfo_editor");
    } catch (error) {
      toast.error(t("game.openEditorFailed"), {
        description: getErrorMessage(error),
      });
    } finally {
      setIsOperating(false);
    }
  };

  if (!status) {
    return (
      <div className='space-y-4'>
        <div className='flex items-center gap-4'>
          <Skeleton className='h-6 w-32' />
          <Skeleton className='h-6 w-24' />
          <Skeleton className='h-6 w-28' />
        </div>
        <div className='flex gap-2'>
          <Skeleton className='h-10 w-32' />
          <Skeleton className='h-10 w-32' />
          <Skeleton className='h-10 w-32' />
        </div>
      </div>
    );
  }

  return (
    <div className='space-y-6'>
      <div className='rounded-lg border bg-card p-4'>
        <h4 className='mb-3 font-medium text-sm'>Current Status</h4>
        <div className='flex flex-wrap items-center gap-4'>
          {statusInfo?.map((item) => {
            const Icon = item.icon;
            return (
              <Tooltip key={item.label}>
                <TooltipTrigger asChild>
                  <div className='flex items-center gap-2'>
                    <Icon className='h-4 w-4' />
                    <span className='text-muted-foreground text-sm'>
                      {item.label}:
                    </span>
                    <Badge
                      variant={
                        item.color as "default" | "secondary" | "destructive"
                      }>
                      {item.value}
                    </Badge>
                  </div>
                </TooltipTrigger>
                <TooltipContent>
                  <p>{item.tooltip}</p>
                </TooltipContent>
              </Tooltip>
            );
          })}
        </div>

        {validate.isSuccess && (
          <InlineMessage
            className='mt-3'
            title={t("game.validationPassed")}
            tone='note'
          />
        )}
        {validate.isError && (
          <InlineMessage
            className='mt-3'
            description={getErrorMessage(validate.error)}
            title={t("game.validationFailed")}
          />
        )}

        {status.is_modified_externally && (
          <div className='mt-3 rounded-md border-yellow-500 border-l-4 bg-yellow-50 p-3 dark:bg-yellow-950/20'>
            <div className='flex items-center gap-2'>
              <AlertTriangle className='h-4 w-4 text-yellow-600' />
              <span className='font-medium text-sm text-yellow-800 dark:text-yellow-200'>
                External modification detected
              </span>
            </div>
            <p className='mt-1 text-xs text-yellow-700 dark:text-yellow-300'>
              The gameinfo.gi file has been modified by another tool. Consider
              creating a backup before making changes.
            </p>
          </div>
        )}

        {!status.backup_exists && (
          <div className='mt-3 rounded-md border-blue-500 border-l-4 bg-blue-50 p-3 dark:bg-blue-950/20'>
            <div className='flex items-center gap-2'>
              <Database className='h-4 w-4 text-blue-600' />
              <span className='font-medium text-blue-800 text-sm dark:text-blue-200'>
                {t("game.noBackupFound")}
              </span>
            </div>
            <p className='mt-1 text-blue-700 text-xs dark:text-blue-300'>
              {t("game.createBackupTip")}
            </p>
          </div>
        )}
      </div>

      <div className='flex flex-wrap gap-3'>
        <Button
          disabled={operating || status.backup_exists}
          onClick={handleBackupGameInfo}
          size='default'
          variant='outline'>
          <Database className='h-4 w-4' />
          {t("game.createBackup")}
        </Button>

        <Button
          disabled={operating || !status.backup_exists}
          onClick={handleRestoreBackup}
          size='default'
          variant='outline'>
          <RefreshCcw className='h-4 w-4' />
          {t("game.restoreBackup")}
        </Button>

        <Button
          disabled={operating}
          onClick={handleResetToVanilla}
          size='default'
          variant='outline'>
          <RotateCcw className='h-4 w-4' />
          {t("game.resetToVanilla")}
        </Button>

        <Button
          disabled={operating}
          onClick={() => validate.mutate(!status.has_mod_paths)}
          size='default'
          variant='outline'>
          <FileCheck className='h-4 w-4' />
          {t("game.validateConfiguration")}
        </Button>

        <Button
          disabled={operating}
          onClick={handleOpenEditor}
          size='default'
          variant='outline'>
          <Edit className='h-4 w-4' />
          {t("game.openInEditor")}
        </Button>
      </div>
    </div>
  );
};

export default GameInfoManagement;
