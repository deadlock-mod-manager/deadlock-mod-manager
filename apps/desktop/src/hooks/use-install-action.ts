import type { ModEntryPoint } from "@/lib/analytics/schema";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useConfirm } from "@/components/providers/alert-dialog";
import useInstallWithCollection from "@/hooks/use-install-with-collection";
import { isGameRunningError } from "@/lib/game-guard";
import { modStateToastId } from "@/lib/mods/mod-state-toast-id";
import { createModToast } from "@/lib/mods/mod-toast";
import { replaceOwnSkinsWith } from "@/lib/mods/own-skins";
import { usePersistedStore } from "@/lib/store";
import type { ModChangeOptions, ModChangeOutcome } from "@/types/mod-change";
import { type LocalMod, type ModFileTree, ModStatus } from "@/types/mods";

type PerformInstallOptions = ModChangeOptions & {
  entryPoint?: ModEntryPoint;
  sameHeroMods?: string[];
  /** Fail instead of offering the game guard override while the game runs. */
  refuseIfGameRunning?: boolean;
};

export type UseInstallActionReturn = {
  performInstall: (
    mod: LocalMod,
    options?: PerformInstallOptions,
  ) => Promise<void>;
  isAnalyzing: boolean;
  currentFileTree: ModFileTree | null;
  showFileSelector: boolean;
  confirmInstallation: (fileTree: ModFileTree) => Promise<void>;
  cancelInstallation: () => void;
  currentMod: LocalMod | null;
};

export const useInstallAction = (): UseInstallActionReturn => {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const setInstalledVpks = usePersistedStore((state) => state.setInstalledVpks);
  const setModStatus = usePersistedStore((state) => state.setModStatus);
  const setModEnabledInCurrentProfile = usePersistedStore(
    (state) => state.setModEnabledInCurrentProfile,
  );
  const {
    install,
    isAnalyzing,
    currentFileTree,
    showFileSelector,
    confirmInstallation,
    cancelInstallation,
    currentMod,
  } = useInstallWithCollection();

  const showOutcome = useCallback(
    (mod: LocalMod, outcome: ModChangeOutcome) => {
      const modToast = createModToast(modStateToastId(mod.remoteId), mod);
      if (outcome.kind === "done") {
        modToast.succeeded(t("notifications.modInstalledSuccessfully"));
      } else if (outcome.kind === "failed") {
        modToast.failed(t("notifications.failedToInstallMod"), {
          description: outcome.reason,
        });
      }
    },
    [t],
  );

  const performInstall = useCallback(
    async (
      mod: LocalMod,
      {
        entryPoint = "library",
        sameHeroMods,
        refuseIfGameRunning,
        onOutcome = (outcome) => showOutcome(mod, outcome),
      }: PerformInstallOptions = {},
    ) => {
      if (mod.usesCriticalPaths) {
        const confirmed = await confirm({
          title: t("criticalPaths.title"),
          body: t("criticalPaths.body"),
          tone: "destructive",
          cancelButton: t("criticalPaths.cancel"),
          actionButton: t("criticalPaths.confirm"),
        });
        if (!confirmed) {
          onOutcome({ kind: "cancelled" });
          return;
        }
      }

      await install(mod, {
        analyticsEntryPoint: entryPoint,
        sameHeroMods,
        refuseIfGameRunning,
        onStart: (m) => {
          setModStatus(m.remoteId, ModStatus.Installing);
        },
        onComplete: (m, result) => {
          setModStatus(m.remoteId, ModStatus.Installed);
          setInstalledVpks(m.remoteId, result.installed_vpks, result.file_tree);
          setModEnabledInCurrentProfile(m.remoteId, true);
          replaceOwnSkinsWith(m);
          onOutcome({ kind: "done" });
        },
        onError: (m, error) => {
          setModStatus(m.remoteId, ModStatus.Downloaded);
          if (!isGameRunningError(error)) {
            onOutcome({ kind: "failed", reason: error.message });
          } else if (refuseIfGameRunning) {
            // Nothing asked the user, so they still have to hear why.
            onOutcome({
              kind: "failed",
              reason: t("gameGuard.blockedDescription"),
            });
          } else {
            onOutcome({ kind: "cancelled" });
          }
        },
        onCancel: (m) => {
          setModStatus(m.remoteId, ModStatus.Downloaded);
          onOutcome({ kind: "cancelled" });
        },
        onSelectionRefused: (m, error) =>
          showOutcome(m, { kind: "failed", reason: error.message }),
      });
    },
    [
      install,
      setModStatus,
      setInstalledVpks,
      setModEnabledInCurrentProfile,
      showOutcome,
      t,
      confirm,
    ],
  );

  return {
    performInstall,
    isAnalyzing,
    currentFileTree,
    showFileSelector,
    confirmInstallation,
    cancelInstallation,
    currentMod,
  };
};
