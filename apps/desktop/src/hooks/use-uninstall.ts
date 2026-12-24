import { TrashIcon } from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useConfirm } from "@/components/providers/alert-dialog";
import { analytics } from "@/lib/analytics";
import { failureOutcome } from "@/lib/analytics/client";
import { downloadManager } from "@/lib/download/manager";
import { getErrorMessage } from "@/lib/errors";
import { invokeGuarded, isGameRunningError } from "@/lib/game-guard";
import logger from "@/lib/logger";
import { modStateToastId } from "@/lib/mods/mod-state-toast-id";
import { createModToast } from "@/lib/mods/mod-toast";
import { checkSkinSetRemoval } from "@/lib/mods/skin-set";
import { noteSquadsHudTurnedOff } from "@/lib/squads/squads-hud-library";
import { usePersistedStore } from "@/lib/store";
import type { ModChangeOptions, ModChangeOutcome } from "@/types/mod-change";
import { type LocalMod, ModStatus } from "@/types/mods";
import { isTauriError } from "@/types/tauri";
import { PROFILE_VPKS_QUERY_KEY } from "./use-vpk-scan";

const useUninstall = () => {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const removeMod = usePersistedStore((state) => state.removeMod);
  const setModStatus = usePersistedStore((state) => state.setModStatus);
  const setModEnabledInCurrentProfile = usePersistedStore(
    (state) => state.setModEnabledInCurrentProfile,
  );
  const getActiveProfile = usePersistedStore((state) => state.getActiveProfile);
  // Don't call useVpkScan here: this hook mounts in every mod card, and each
  // subscription would scan the addons folder on mount.
  const queryClient = useQueryClient();

  const showOutcome = (
    mod: LocalMod,
    remove: boolean,
    outcome: ModChangeOutcome,
  ) => {
    const modToast = createModToast(
      modStateToastId(mod.remoteId),
      mod,
      mod.status === ModStatus.Installed ? "on" : "off",
    );
    if (outcome.kind === "done") {
      modToast.succeeded(
        remove ? t("mods.deleteSuccess") : t("mods.disableSuccess"),
        { isOn: false },
      );
    } else if (outcome.kind === "failed") {
      modToast.failed(remove ? t("mods.deleteError") : t("mods.disableError"), {
        description: outcome.reason,
      });
    }
  };

  /** Toasts its own result unless `onOutcome` takes it; resolves false if cancelled or failed. */
  const uninstall = async (
    mod: LocalMod,
    remove: boolean,
    {
      onOutcome = (outcome) => showOutcome(mod, remove, outcome),
    }: ModChangeOptions = {},
  ): Promise<boolean> => {
    const attempt = analytics.start("library_mod_state", {
      action: remove ? "delete" : "disable",
      mod_id: mod.remoteId,
    });
    try {
      if (remove) {
        const shouldUninstall = !!(await confirm({
          title: t("mods.deleteConfirmTitle"),
          body: t("mods.deleteConfirmBody"),
          tone: "destructive",
          icon: TrashIcon,
          actionButton: t("mods.deleteConfirmAction"),
          cancelButton: t("mods.deleteConfirmCancel"),
        }));
        if (!shouldUninstall) {
          attempt.finish("cancelled");
          onOutcome({ kind: "cancelled" });
          return false;
        }
      }

      const activeProfile = getActiveProfile();
      const profileFolder = activeProfile?.folderName ?? null;

      if (remove) {
        checkSkinSetRemoval(queryClient, mod.remoteId);
        await downloadManager.discardDownload(mod.remoteId);
      }

      if (mod.status === ModStatus.Installed) {
        logger
          .withMetadata({
            modId: mod.remoteId,
            vpks: mod.installedVpks,
            profileFolder,
          })
          .info("Uninstalling mod");
        if (remove) {
          await invokeGuarded("purge_mod", {
            modId: mod.remoteId,
            vpks: mod.installedVpks ?? [],
            profileFolder,
          });
        } else {
          await invokeGuarded("uninstall_mod", {
            modId: mod.remoteId,
            vpks: mod.installedVpks ?? [],
            profileFolder,
          });
          setModStatus(mod.remoteId, ModStatus.Downloaded);
          setModEnabledInCurrentProfile(mod.remoteId, false);
        }
      } else if (remove) {
        logger
          .withMetadata({ modId: mod.remoteId, profileFolder })
          .info("Purging disabled mod");
        await invokeGuarded("purge_mod", {
          modId: mod.remoteId,
          vpks: [],
          profileFolder,
        });
      }

      if (remove) {
        removeMod(mod.remoteId);
        queryClient.invalidateQueries({ queryKey: PROFILE_VPKS_QUERY_KEY });
      }

      noteSquadsHudTurnedOff(mod);
      attempt.finish("completed");
      onOutcome({ kind: "done" });
      return true;
    } catch (error) {
      attempt.finish(
        failureOutcome(isTauriError(error) ? error.kind : undefined),
      );
      if (isGameRunningError(error)) {
        onOutcome({ kind: "cancelled" });
        return false;
      }
      // Tauri rejects with a plain {kind, message} object, which `errorOnly`
      // renders as an empty line.
      logger
        .withMetadata({ modId: mod.remoteId, remove, error })
        .error("Failed to uninstall mod");

      onOutcome({
        kind: "failed",
        reason:
          isTauriError(error) && error.kind === "vpkInUse"
            ? t("mods.deleteErrorVpkInUse")
            : getErrorMessage(error),
      });
      return false;
    }
  };

  return { uninstall };
};

export default useUninstall;
