import { TrashIcon } from "@phosphor-icons/react";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useConfirm } from "@/components/providers/alert-dialog";
import { analytics } from "@/lib/analytics";
import { failureOutcome } from "@/lib/analytics/client";
import { isSquadsHud } from "@/lib/constants";
import { downloadManager } from "@/lib/download/manager";
import logger from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import { type LocalMod, ModStatus } from "@/types/mods";
import { isTauriError } from "@/types/tauri";
import { PROFILE_VPKS_QUERY_KEY } from "./use-vpk-scan";
import { invokeGuarded } from "@/lib/game-guard";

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

  /** Toasts its own errors; resolves false if cancelled or failed. */
  const uninstall = async (
    mod: LocalMod,
    remove: boolean,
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
          return false;
        }
      }

      const activeProfile = getActiveProfile();
      const profileFolder = activeProfile?.folderName ?? null;

      if (remove) await downloadManager.discardDownload(mod.remoteId);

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

      // The user turned the icon HUD off; launches stop adding it back.
      if (isSquadsHud(mod)) {
        usePersistedStore.getState().setSquadsIconHud(false);
      }
      attempt.finish("completed");
      toast.success(
        remove ? t("mods.deleteSuccess") : t("mods.disableSuccess"),
      );
      return true;
    } catch (error) {
      attempt.finish(
        failureOutcome(isTauriError(error) ? error.kind : undefined),
      );
      // Tauri rejects with a plain {kind, message} object, which `errorOnly`
      // renders as an empty line.
      logger
        .withMetadata({ modId: mod.remoteId, remove, error })
        .error("Failed to uninstall mod");

      if (isTauriError(error) && error.kind === "vpkInUse") {
        toast.error(remove ? t("mods.deleteError") : t("mods.disableError"), {
          description: t("mods.deleteErrorVpkInUse"),
        });
        return false;
      }

      toast.error(remove ? t("mods.deleteError") : t("mods.disableError"));
      return false;
    }
  };

  return { uninstall };
};

export default useUninstall;
