import { Button } from "@deadlock-mods/ui/components/button";
import { Progress } from "@deadlock-mods/ui/components/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@deadlock-mods/ui/components/select";
import { toast } from "@deadlock-mods/ui/components/sonner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@deadlock-mods/ui/components/table";
import {
  ArchiveIcon,
  ClockIcon,
  FolderOpenIcon,
  HardDrivesIcon,
  PlusIcon,
  TrashIcon,
} from "@phosphor-icons/react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useConfirm } from "@/components/providers/alert-dialog";
import { RestoreBackupDialog } from "@/components/settings/restore-backup-dialog";
import { SettingRow } from "@/components/settings/setting-row";
import logger from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import {
  type AddonsBackup,
  BACKUP_MODES,
  type BackupMode,
  type RestoredBackup,
  type RestoreStrategy,
} from "@/types/backup";
import { invokeGuarded } from "@/lib/game-guard";
import { unresolvedNativeProvenance } from "@/lib/mods/native-provenance";

const formatFileSize = (bytes: number): string => {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / k ** i).toFixed(2)} ${sizes[i]}`;
};

const formatDate = (timestamp: number): string => {
  const date = new Date(timestamp * 1000);
  return date.toLocaleString();
};

interface BackupProgress {
  stage: string;
  progress: number;
  message: string;
  vpk_count?: number;
  filename?: string;
}

const MAX_BACKUP_OPTIONS = [
  { value: "1", label: "1" },
  { value: "3", label: "3" },
  { value: "5", label: "5" },
  { value: "10", label: "10" },
  { value: "0", label: "unlimited" },
];

const MAX_BACKUP_DESCRIPTION_ID = "settings-max-backup-count-description";
const BACKUP_MODE_DESCRIPTION_ID = "settings-backup-mode-description";

const BACKUP_MODE_LABELS = {
  off: "settings.backupModeOff",
  batch: "settings.backupModeBatch",
  always: "settings.backupModeAlways",
} as const satisfies Record<BackupMode, string>;

const RESTORE_TOAST_ID = "restore-addons-backup";

export const AddonsBackupManagement = () => {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const [backups, setBackups] = useState<AddonsBackup[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [restoreDialogOpen, setRestoreDialogOpen] = useState(false);
  const [selectedBackup, setSelectedBackup] = useState<string | null>(null);
  const [backupProgress, setBackupProgress] = useState<BackupProgress | null>(
    null,
  );
  const backupMode = usePersistedStore((state) => state.backupMode);
  const setBackupMode = usePersistedStore((state) => state.setBackupMode);
  const maxBackupCount = usePersistedStore((state) => state.maxBackupCount);
  const setMaxBackupCount = usePersistedStore(
    (state) => state.setMaxBackupCount,
  );
  const restoreModsFromManifest = usePersistedStore(
    (state) => state.restoreModsFromManifest,
  );
  const syncProfileEnabledMods = usePersistedStore(
    (state) => state.syncProfileEnabledMods,
  );
  const getActiveProfile = usePersistedStore((state) => state.getActiveProfile);

  const loadBackups = useCallback(async () => {
    try {
      setLoading(true);
      const backupList = await invoke<AddonsBackup[]>("list_addons_backups");
      setBackups(backupList);
      logger.withMetadata({ count: backupList.length }).info("Loaded backups");
    } catch (error) {
      logger.withError(error).error("Failed to load backups");
      toast.error(t("settings.backupDeleteFailed"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadBackups();
  }, [loadBackups]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;

    const setupProgressListener = async () => {
      unlisten = await listen<BackupProgress>("backup-progress", (event) => {
        setBackupProgress(event.payload);

        if (event.payload.stage === "completed") {
          setCreating(false);
          setBackupProgress(null);
          toast.success(t("settings.backupCreated"));
          loadBackups();
        }
      });
    };

    setupProgressListener();

    return () => {
      if (unlisten) {
        unlisten();
      }
    };
  }, [t, loadBackups]);

  const handleCreateBackup = async () => {
    if (maxBackupCount > 0 && backups.length >= maxBackupCount) {
      const confirmed = await confirm({
        title: t("settings.backupWillRemoveOldest"),
        body: t("settings.backupWillRemoveOldestDescription", {
          count: backups.length - maxBackupCount + 1,
        }),
        actionButton: t("settings.createBackup"),
      });
      if (!confirmed) return;
    }

    try {
      setCreating(true);
      setBackupProgress(null);
      const backup = await invoke<AddonsBackup>("create_addons_backup", {
        maxBackups: maxBackupCount,
      });
      logger.withMetadata({ backup }).info("Backup created");
    } catch (error) {
      setCreating(false);
      setBackupProgress(null);
      logger.withError(error).error("Failed to create backup");
      toast.error(t("settings.backupCreationFailed"));
    }
  };

  const handleRestoreBackup = (fileName: string) => {
    setSelectedBackup(fileName);
    setRestoreDialogOpen(true);
  };

  const handleConfirmRestore = async (strategy: RestoreStrategy) => {
    if (!selectedBackup) return;

    try {
      toast.loading(t("settings.restoringBackup"), { id: RESTORE_TOAST_ID });
      const restored = await invokeGuarded<RestoredBackup>(
        "restore_addons_backup",
        { fileName: selectedBackup, strategy },
      );
      const activeProfile = getActiveProfile();
      if (activeProfile) {
        await restoreModsFromManifest();
        await syncProfileEnabledMods(activeProfile.id);
      }
      // Mod Options reads the file tree, which the manifest doesn't record.
      const { profiles, setInstalledVpks, setModSource } =
        usePersistedStore.getState();
      const restoredProfile = Object.values(profiles).find(
        (profile) => profile.folderName === restored.profileFolder,
      );
      for (const mod of restored.mods) {
        const remembered = restoredProfile?.mods.find(
          (entry) => entry.remoteId === mod.modId,
        )?.source;
        const saved = restored.sourceProvenance.find(
          (entry) => entry.modId === mod.modId,
        )?.source;
        if (restoredProfile && (saved || remembered)) {
          const source =
            saved ?? (remembered && unresolvedNativeProvenance(remembered));
          if (source) setModSource(mod.modId, source, restoredProfile.id);
        }
        if (restoredProfile && mod.fileTree) {
          setInstalledVpks(
            mod.modId,
            mod.installedVpks,
            mod.fileTree,
            restoredProfile.id,
          );
        }
      }
      if (restored.mods.length === 0) {
        // Older/full backups carry files but no exact native release evidence.
        for (const profile of Object.values(profiles)) {
          for (const mod of profile.mods) {
            if (mod.source)
              setModSource(
                mod.remoteId,
                unresolvedNativeProvenance(mod.source),
                profile.id,
              );
          }
        }
      }
      toast.success(t("settings.backupRestored"), { id: RESTORE_TOAST_ID });
      logger
        .withMetadata({ fileName: selectedBackup, strategy })
        .info("Backup restored");
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      logger
        .withError(error instanceof Error ? error : new Error(errorMessage))
        .error("Failed to restore backup");
      toast.error(t("settings.backupRestoreFailed"), {
        id: RESTORE_TOAST_ID,
        description: errorMessage,
      });
    } finally {
      setSelectedBackup(null);
    }
  };

  const handleDeleteBackup = async (fileName: string) => {
    const confirmed = await confirm({
      title: t("settings.deleteBackupConfirm"),
      actionButton: t("settings.deleteBackupConfirmAction"),
      cancelButton: t("common.cancel"),
    });
    if (!confirmed) return;

    try {
      await invoke("delete_addons_backup", { fileName });
      toast.success(t("settings.backupDeleted"));
      logger.withMetadata({ fileName }).info("Backup deleted");
      await loadBackups();
    } catch (error) {
      logger.withError(error).error("Failed to delete backup");
      toast.error(t("settings.backupDeleteFailed"));
    }
  };

  const handleOpenBackupsFolder = async () => {
    try {
      await invoke("open_addons_backups_folder");
    } catch (error) {
      logger.withError(error).error("Failed to open backups folder");
      toast.error(t("settings.failedToOpenFolder"));
    }
  };

  const handleMaxBackupCountChange = async (value: string) => {
    const newCount = Number.parseInt(value, 10);
    setMaxBackupCount(newCount);

    if (newCount > 0 && backups.length > newCount) {
      try {
        const pruned = await invoke<number>("prune_addons_backups", {
          maxCount: newCount,
        });
        if (pruned > 0) {
          toast.success(t("settings.backupsPruned", { count: pruned }));
          await loadBackups();
        }
      } catch (error) {
        logger.withError(error).error("Failed to prune backups");
      }
    }
  };

  const totalSize = backups.reduce((sum, backup) => sum + backup.file_size, 0);

  const renderBackupList = () => {
    if (loading) {
      return (
        <div className='flex items-center justify-center py-8'>
          <div className='text-muted-foreground'>{t("common.loading")}...</div>
        </div>
      );
    }

    if (backups.length === 0) {
      return (
        <div className='flex flex-col items-center justify-center rounded-lg border border-dashed py-12'>
          <ArchiveIcon className='h-12 w-12 text-muted-foreground mb-4' />
          <p className='text-muted-foreground'>
            {t("settings.noBackupsFound")}
          </p>
        </div>
      );
    }

    return (
      <div className='rounded-lg border'>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                <div className='flex items-center gap-2'>
                  <ClockIcon className='h-4 w-4' />
                  {t("settings.backupDate")}
                </div>
              </TableHead>
              <TableHead>
                <div className='flex items-center gap-2'>
                  <HardDrivesIcon className='h-4 w-4' />
                  {t("settings.backupSize")}
                </div>
              </TableHead>
              <TableHead>
                <div className='flex items-center gap-2'>
                  <ArchiveIcon className='h-4 w-4' />
                  {t("settings.backupVpkCount")}
                </div>
              </TableHead>
              <TableHead className='text-right'>
                {t("common.actions")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {backups.map((backup) => (
              <TableRow
                key={backup.file_name}
                data-backup-name={backup.file_name}>
                <TableCell className='font-medium'>
                  {formatDate(backup.created_at)}
                  {backup.file_name.startsWith("addons-backup-repair-") && (
                    <span className='block text-xs text-muted-foreground'>
                      {t("repairModFolder.action")}
                    </span>
                  )}
                  {backup.mod_names.length > 0 && (
                    <span className='block text-xs text-muted-foreground'>
                      {t("settings.updateBackupOf", {
                        mods: backup.mod_names.join(", "),
                      })}
                    </span>
                  )}
                </TableCell>
                <TableCell>{formatFileSize(backup.file_size)}</TableCell>
                <TableCell>{backup.addons_count}</TableCell>
                <TableCell className='text-right'>
                  <div className='flex items-center justify-end gap-2'>
                    <Button
                      size='sm'
                      variant='outline'
                      onClick={() => handleRestoreBackup(backup.file_name)}>
                      {t("settings.restoreBackup")}
                    </Button>
                    <Button
                      size='sm'
                      variant='destructive'
                      onClick={() => handleDeleteBackup(backup.file_name)}>
                      <TrashIcon className='h-4 w-4' />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    );
  };

  return (
    <div className='space-y-4'>
      <div className='space-y-4 rounded-lg border p-4'>
        <SettingRow
          description={t("settings.backupModeDescription")}
          descriptionId={BACKUP_MODE_DESCRIPTION_ID}
          title={t("settings.backupMode")}>
          <Select
            value={backupMode}
            onValueChange={(value) => setBackupMode(value as BackupMode)}>
            <SelectTrigger
              aria-describedby={BACKUP_MODE_DESCRIPTION_ID}
              aria-label={t("settings.backupMode")}
              className='w-56 normal-case'
              id='settings-backup-mode'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {BACKUP_MODES.map((mode) => (
                <SelectItem key={mode} value={mode}>
                  {t(BACKUP_MODE_LABELS[mode])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>

        <SettingRow
          description={t("settings.maxBackupCountDescription")}
          descriptionId={MAX_BACKUP_DESCRIPTION_ID}
          title={t("settings.maxBackupCount")}>
          <Select
            value={String(maxBackupCount)}
            onValueChange={handleMaxBackupCountChange}>
            <SelectTrigger
              aria-describedby={MAX_BACKUP_DESCRIPTION_ID}
              aria-label={t("settings.maxBackupCount")}
              className='w-32'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MAX_BACKUP_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.value === "0"
                    ? t("settings.unlimitedBackups")
                    : option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>
      </div>

      <div className='flex items-center justify-between'>
        <div className='flex items-center gap-4'>
          <Button
            disabled={creating}
            onClick={handleCreateBackup}
            variant='default'>
            <PlusIcon className='h-4 w-4' />
            {t("settings.createBackup")}
          </Button>
          <Button onClick={handleOpenBackupsFolder} variant='outline'>
            <FolderOpenIcon className='h-4 w-4' />
            {t("settings.openBackupsFolder")}
          </Button>
        </div>
        {backups.length > 0 && (
          <div className='text-muted-foreground text-sm'>
            {backups.length} {t("addons.backup")}{" "}
            {backups.length === 1 ? "" : "s"} • {formatFileSize(totalSize)}{" "}
            {t("addons.total")}
          </div>
        )}
      </div>

      {backupProgress && (
        <div className='space-y-2 rounded-lg border bg-card p-4'>
          <div className='flex items-center justify-between'>
            <span className='text-sm font-medium'>
              {backupProgress.message.startsWith("settings.")
                ? t(backupProgress.message.replace("settings.", ""))
                : backupProgress.message}
              {backupProgress.vpk_count &&
                ` (${backupProgress.vpk_count} VPK files)`}
              {backupProgress.filename && `: ${backupProgress.filename}`}
            </span>
            <span className='text-muted-foreground text-sm'>
              {backupProgress.progress}%
            </span>
          </div>
          <Progress value={backupProgress.progress} className='h-2' />
        </div>
      )}

      {renderBackupList()}

      {selectedBackup && (
        <RestoreBackupDialog
          backupFileName={selectedBackup}
          onConfirm={handleConfirmRestore}
          onOpenChange={setRestoreDialogOpen}
          open={restoreDialogOpen}
        />
      )}
    </div>
  );
};
