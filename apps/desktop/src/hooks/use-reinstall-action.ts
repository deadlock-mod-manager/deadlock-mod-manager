import { toast } from "@deadlock-mods/ui/components/sonner";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { useConfirm } from "@/components/providers/alert-dialog";
import { type ReinstallStep, useReinstallMod } from "@/hooks/use-reinstall-mod";
import { showDownloadInToast } from "@/lib/download/download-toast";
import { downloadManager } from "@/lib/download/manager";
import { DownloadCancelledError } from "@/lib/download/queue";
import { isDownloadInProgress } from "@/lib/download/status";
import { getErrorMessage } from "@/lib/errors";
import { isGameRunningError } from "@/lib/game-guard";
import { createLogger } from "@/lib/logger";
import { isLocalMod } from "@/lib/mods/installed-helpers";
import { createModToast } from "@/lib/mods/mod-toast";
import { showPickFilesToast } from "@/lib/mods/pick-files-toast";
import { isNativeSourceMod } from "@/lib/mod-sources";
import { requiresFileSelection } from "@/lib/mods/mod-variants";
import { reportModResult } from "@/lib/report-result";
import { usePersistedStore } from "@/lib/store";
import { findLocalMod } from "@/lib/store/selectors";
import { type LocalMod, ModStatus } from "@/types/mods";

const logger = createLogger("reinstall-action");

/**
 * Download statuses are left out: they outlive a download that never reported
 * back, so whether one is running is asked of the download queue on click.
 */
const BUSY_STATUSES = new Set<ModStatus>([
  ModStatus.Installing,
  ModStatus.Removing,
]);

/**
 * A "manual" outcome also covers a declined prompt, which leaves no files to
 * pick: the earlier selection was restored, or there was only one.
 */
const needsFilePick = (before: LocalMod): boolean => {
  const { localMods } = usePersistedStore.getState();
  const tree = findLocalMod(localMods, before.remoteId)?.installedFileTree;
  if (!tree) return true;
  const hadSelection = before.installedFileTree?.files.some(
    (file) => file.is_selected,
  );
  return requiresFileSelection(tree) && !hadSelection;
};

/**
 * Confirmation, progress and result reporting around {@link useReinstallMod},
 * so the card button and the context menu entry behave identically.
 */
export const useReinstallAction = (mod: LocalMod) => {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const { reinstallMod } = useReinstallMod();
  const [step, setStep] = useState<ReinstallStep | null>(null);

  const isReinstalling = step !== null;
  const isBusy = isReinstalling || BUSY_STATUSES.has(mod.status);
  // A local mod has no source to download from, so a reinstall would only
  // delete it.
  const canReinstall = !isLocalMod(mod) && !isNativeSourceMod(mod.remoteId);

  const reinstall = useCallback(async () => {
    if (isBusy || !canReinstall) {
      return;
    }

    const hasDownloadStatus = isDownloadInProgress(mod.status);
    if (hasDownloadStatus && downloadManager.isQueued(mod.remoteId)) {
      toast.info(t("downloads.alreadyQueued"));
      return;
    }

    const confirmed = await confirm({
      title: t("reinstall.confirmTitle", { modName: mod.name }),
      body: t("reinstall.confirmBody"),
      actionButton: t("reinstall.action"),
      cancelButton: t("common.cancel"),
    });
    if (!confirmed) {
      return;
    }

    const { name: modName, remoteId } = mod;
    const wasOn =
      mod.status === ModStatus.Installed || (mod.missingVpks?.length ?? 0) > 0;
    const modToast = createModToast(
      `reinstall:${remoteId}`,
      mod,
      wasOn ? "turnsOn" : "off",
    );
    const title = t("reinstall.inProgress", { modName });
    let download: ReturnType<typeof showDownloadInToast> | undefined;

    const showStep = (next: ReinstallStep) => {
      download?.stop();
      if (next === "downloading") {
        download = showDownloadInToast({
          modToast,
          modId: remoteId,
          title,
          t,
          onDiscard: () => setStep(null),
        });
        return;
      }
      modToast.working(title, {
        description: t(`reinstall.step.${next}`),
        progress: next === "installing" ? 1 : undefined,
      });
    };

    setStep("purging");
    showStep("purging");
    try {
      const result = await reinstallMod(mod, {
        onStep: (next) => {
          if (
            next === "downloading" &&
            hasDownloadStatus &&
            !downloadManager.isQueued(mod.remoteId)
          ) {
            // A download status with no download behind it is stale and blocks
            // the move back to Downloading. It's cleared here rather than up
            // front because the purge can fail, or wait on a prompt while a
            // download starts.
            usePersistedStore
              .getState()
              .setModStatus(mod.remoteId, ModStatus.FailedToDownload);
          }
          setStep(next);
          showStep(next);
        },
        onDownloadProgress: (fraction) => download?.onProgress(fraction),
      });
      download?.stop();

      switch (result.outcome) {
        case "restored":
        case "downloadedOnly":
          reportModResult(
            modToast,
            "succeeded",
            t("reinstall.success", { modName }),
          );
          break;
        case "manual":
          if (needsFilePick(mod)) {
            modToast.dismiss();
            showPickFilesToast(mod, t);
            break;
          }
          modToast.notice(
            t("mods.installToast.notInstalled", { name: modName }),
            { description: t("mods.installToast.notInstalledBody") },
          );
          break;
        case "failed":
          if (result.error === DownloadCancelledError.MESSAGE) {
            modToast.notice(t("reinstall.cancelled", { modName }), {
              description: t("reinstall.cancelledBody"),
            });
            break;
          }
          reportModResult(
            modToast,
            "failed",
            t("reinstall.failed", { modName }),
            { description: result.error },
          );
          break;
      }
    } catch (error) {
      // The old files couldn't be removed, usually because the game guard
      // blocked it or a file is read-only. The mod is left as it was.
      logger.withError(error).warn("Reinstall aborted");
      if (isGameRunningError(error)) {
        modToast.dismiss();
        return;
      }
      reportModResult(modToast, "failed", t("reinstall.failed", { modName }), {
        description: getErrorMessage(error),
        isOn: wasOn,
      });
    } finally {
      download?.stop();
      setStep(null);
    }
  }, [canReinstall, confirm, isBusy, mod, reinstallMod, t]);

  const label = step ? t(`reinstall.step.${step}`) : t("reinstall.action");

  return { reinstall, isReinstalling, isBusy, canReinstall, step, label };
};
