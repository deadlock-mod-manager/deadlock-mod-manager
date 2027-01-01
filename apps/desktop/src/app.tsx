import { toast } from "@deadlock-mods/ui/components/sonner";
import { TooltipProvider } from "@deadlock-mods/ui/components/tooltip";
import { QueryClientProvider, useMutation } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Outlet } from "react-router";
import { DownloadsToastRenderer } from "./components/downloads/downloads-toast-renderer";
import { FontInstallDialog } from "./components/downloads/font-install-dialog";
import { ProgressProvider } from "./components/downloads/progress-indicator";
import { ForgeInstallRenderer } from "./components/forge-install-renderer";
import { GameGuardRenderer } from "./components/game-guard-renderer";
import { LaunchHealthRenderer } from "./components/launch-health/launch-health-renderer";
import { ModHealthRenderer } from "./components/mod-health/mod-health-renderer";
import { FoundryProvider } from "./components/foundry/foundry-context";
import { GamePresenceRenderer } from "./components/game-presence-renderer";
import { MatchSyncNoticeDialog } from "./components/match-sync/match-sync-notice-dialog";
import { MatchSyncRenderer } from "./components/match-sync-renderer";
import { NukeReinstallHost } from "./components/my-mods/nuke-reinstall-dialog";
import AppBackground from "./components/app-background";
import GlobalPluginRenderer from "./components/global-plugin-renderer";
import { UpdateDialog } from "./components/layout/update-dialog";
import { TauriAppWindowProvider } from "./components/layout/window-controls/window-context";
import { OnboardingWizard } from "./components/onboarding/onboarding-wizard";
import { PerformanceRenderer } from "./components/performance/performance-renderer";
import { TelemetryConsentDialog } from "./components/telemetry/telemetry-consent-dialog";
import { LaunchRepairProvider } from "./components/providers/launch-repair";
import { FilePermissionsRenderer } from "./components/file-permissions-renderer";
import { AlertDialogProvider } from "./components/providers/alert-dialog";
import { ModelConflictProvider } from "./components/providers/model-conflict";
import { invokeGuarded, isGameRunningError } from "@/lib/game-guard";
import { AppProvider } from "./components/providers/app";
import { CompatibilityReviewProvider } from "./components/providers/compatibility-review";
import { ThemeProvider } from "./components/providers/theme";
import { ThemeOverridesProvider } from "./components/providers/theme-overrides";
import { AnalyticsProvider } from "./contexts/analytics-context";
import { useAutoUpdate } from "./hooks/use-auto-update";
import { useCrosshairConfigReconciliation } from "./hooks/use-crosshair-config-reconciliation";
import { useGameinfoAutoReset } from "./hooks/use-gameinfo-auto-reset";
import { useDeepLink, useOneClickInstall } from "./hooks/use-deep-link";
import { RemoteInstallPairDialog } from "./components/remote-install-pair-dialog";
import { useIngestToolInit } from "./hooks/use-ingest-tool-init";
import { useLanguageListener } from "./hooks/use-language-listener";
import { useMissingVpkDetection } from "./hooks/use-missing-vpk-detection";
import { LibraryMaintenanceRenderer } from "./components/library-maintenance-renderer";
import { LiveBridgeRenderer } from "./components/live-bridge-renderer";
import { useGameBananaCatalogSync } from "./hooks/use-gamebanana-catalog-sync";
import { useRemoteInstallPoll } from "./hooks/use-remote-install";
import { useSourceInstall } from "./hooks/use-source-install";
import { NativeSourceLinkHandler } from "./components/mod-sources/native-source-link-handler";
import { SilentLaunchRenderer } from "./components/silent-launch-renderer";
import { SquadsRuntime } from "./components/layout/squads-runtime";
import { SkinRuntime } from "./components/layout/skin-runtime";
import { Layout } from "./layout";
import { queryClient } from "./lib/client";
import { downloadManager } from "./lib/download/manager";
import { isSquadDownload } from "./lib/mods/installed-helpers";
import { usePersistedStore } from "./lib/store";
import logger from "./lib/logger";
import type { RuntimeBootstrap } from "./lib/runtime-bootstrap";
import type { StorageReadyStatus } from "./lib/store/storage";
import type { FontInfo } from "./types/mods";
import { usePerfBackgroundSync } from "@/hooks/performance/use-perf-background-sync";
import { useHostedSourcesSync } from "@/hooks/use-hosted-sources-sync";
import { useSkinRuntimes } from "@/lib/squads/use-skin-runtimes";
import { useSyncJoinLinks } from "@/lib/squads/use-sync-join-links";
import { useAccountLinkListener } from "@/lib/auth/account-link-listener";

interface PendingFontInstall {
  modId: string;
  fonts: FontInfo[];
}

const FONT_ACTION_FAILURES = {
  install_mod_fonts: "fontInstall.installFailed",
  discard_mod_fonts: "fontInstall.discardFailed",
} as const;

type FontAction = {
  command: keyof typeof FONT_ACTION_FAILURES;
  modId: string;
};

type AppProps = {
  runtime: RuntimeBootstrap;
  storage: StorageReadyStatus;
};

// Deep links install mods, which can open conflict and game-guard dialogs, so
// the listener must mount inside their providers rather than in App itself.
const DeepLinkListener = () => {
  const installFromLink = useOneClickInstall();
  useDeepLink(installFromLink);
  useRemoteInstallPoll(installFromLink);
  useSourceInstall();
  return null;
};

const App = ({ runtime, storage }: AppProps) => {
  const integrations = runtime.integrations;
  useLanguageListener();
  useAccountLinkListener();
  useCrosshairConfigReconciliation();
  useGameinfoAutoReset();
  useMissingVpkDetection();
  useGameBananaCatalogSync();
  usePerfBackgroundSync();
  useHostedSourcesSync();
  // Outside SquadsRuntime, so a link that arrives while Squads is off is dropped.
  useSyncJoinLinks();
  const { skins, squads } = useSkinRuntimes();
  useIngestToolInit(integrations?.ingestion !== "disabled");
  const { t } = useTranslation();
  const hasReportedStorageFailure = useRef(false);

  const [pendingFontInstalls, setPendingFontInstalls] = useState<
    PendingFontInstall[]
  >([]);
  const activePendingFontInstall = pendingFontInstalls[0] ?? null;

  const {
    showUpdateDialog,
    update,
    isDownloading,
    downloadProgress,
    handleUpdate,
    handleDismiss,
  } = useAutoUpdate(integrations?.updater !== "disabled");

  useEffect(() => {
    if (hasReportedStorageFailure.current) return;
    const recovery = runtime.stateFileRecovery;
    const openFolder = recovery
      ? {
          label: t("persist.openFolder"),
          onClick: () => {
            invoke("show_in_folder", { path: recovery.folder }).catch(
              (error) => {
                logger.withError(error).warn("Failed to open state folder");
              },
            );
          },
        }
      : undefined;

    if (!storage.ok) {
      hasReportedStorageFailure.current = true;
      toast.error(t("persist.loadFailed"), {
        description: t(
          recovery
            ? "persist.lockedDescription"
            : "persist.loadFailedDescription",
          { reason: storage.reason ?? "unknown" },
        ),
        duration: Infinity,
        action: openFolder,
      });
    } else if (recovery?.backupPath) {
      hasReportedStorageFailure.current = true;
      toast.warning(t("persist.resetTitle"), {
        description: t("persist.resetDescription", {
          reason: recovery.reason,
          fileName: recovery.backupPath.split(/[\\/]/).pop(),
        }),
        duration: Infinity,
        action: openFolder,
      });
    }
  }, [runtime, storage, t]);

  const dequeuePendingFontInstall = useCallback(() => {
    setPendingFontInstalls((currentQueue) => currentQueue.slice(1));
  }, []);

  useEffect(() => {
    downloadManager.setFontsFoundHandler((modId, _modName, fonts) => {
      if (isSquadDownload(usePersistedStore.getState().localMods, modId)) {
        invoke("discard_mod_fonts", { modId }).catch((error) =>
          logger
            .withMetadata({ modId })
            .withError(error)
            .warn("Could not discard a squad skin's fonts"),
        );
        return;
      }
      setPendingFontInstalls((currentQueue) => [
        ...currentQueue,
        { modId, fonts },
      ]);
    });
  }, []);

  const fontAction = useMutation({
    // Discarding only clears the stash in app data, so it is not guarded.
    mutationFn: ({ command, modId }: FontAction) =>
      command === "install_mod_fonts"
        ? invokeGuarded<void>(command, { modId })
        : invoke<void>(command, { modId }),
    meta: { skipGlobalErrorHandler: true },
    onSuccess: dequeuePendingFontInstall,
    onError: (error, { command, modId }) => {
      if (isGameRunningError(error)) return;
      logger
        .withMetadata({ modId, command })
        .withError(error)
        .error("Mod font action failed");
    },
  });
  // Declining the game-running override is a choice, not a failure. The dialog
  // stays up so they can install once the game is closed.
  const fontActionError =
    fontAction.isError && !isGameRunningError(fontAction.error)
      ? t(FONT_ACTION_FAILURES[fontAction.variables.command])
      : undefined;

  const runFontAction = (command: FontAction["command"]) => {
    if (!activePendingFontInstall) return;
    fontAction.mutate({ command, modId: activePendingFontInstall.modId });
  };

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider storageKey='deadlock-theme-v2'>
        <AnalyticsProvider>
          <AppProvider>
            <ProgressProvider>
              <TooltipProvider>
                <AlertDialogProvider>
                  <ModelConflictProvider>
                    <CompatibilityReviewProvider>
                      <LaunchRepairProvider>
                        <TauriAppWindowProvider>
                          <ThemeOverridesProvider>
                            <FoundryProvider>
                              <Layout>
                                {/* Inside the layout, so the sidebar stays while a page loads. */}
                                <Suspense>
                                  <Outlet />
                                </Suspense>
                              </Layout>
                              <NukeReinstallHost />
                            </FoundryProvider>
                          </ThemeOverridesProvider>
                          <LibraryMaintenanceRenderer />
                          <AppBackground />
                          <GlobalPluginRenderer />
                          {integrations?.presence !== "disabled" && (
                            <GamePresenceRenderer />
                          )}
                          {runtime.features.matchSync &&
                            integrations?.matchSync !== "disabled" && (
                              <>
                                <MatchSyncRenderer />
                                <MatchSyncNoticeDialog />
                              </>
                            )}
                          <ForgeInstallRenderer />
                          <LiveBridgeRenderer />
                          <GameGuardRenderer />
                          <DeepLinkListener />
                          <SilentLaunchRenderer />
                          {skins && <SkinRuntime />}
                          {squads && <SquadsRuntime />}
                          <NativeSourceLinkHandler />
                          <RemoteInstallPairDialog />
                          <FilePermissionsRenderer />
                          <PerformanceRenderer />
                          <LaunchHealthRenderer />
                          <ModHealthRenderer />
                          <UpdateDialog
                            downloadProgress={downloadProgress}
                            isDownloading={isDownloading}
                            onOpenChange={handleDismiss}
                            onUpdate={handleUpdate}
                            open={showUpdateDialog}
                            update={update}
                          />
                          <OnboardingWizard />
                          <TelemetryConsentDialog />
                          <DownloadsToastRenderer />
                          <FontInstallDialog
                            error={fontActionError}
                            fonts={activePendingFontInstall?.fonts ?? []}
                            isOpen={activePendingFontInstall !== null}
                            onInstall={() => runFontAction("install_mod_fonts")}
                            onSkip={() => runFontAction("discard_mod_fonts")}
                          />
                        </TauriAppWindowProvider>
                      </LaunchRepairProvider>
                    </CompatibilityReviewProvider>
                  </ModelConflictProvider>
                </AlertDialogProvider>
              </TooltipProvider>
            </ProgressProvider>
          </AppProvider>
        </AnalyticsProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
};

export default App;
