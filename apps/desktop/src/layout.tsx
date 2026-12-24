import { Suspense } from "react";
import { useLocation } from "react-router";
import { Dialog } from "@deadlock-mods/ui/components/dialog";
import {
  SidebarInset,
  SidebarProvider,
} from "@deadlock-mods/ui/components/sidebar";
import { BisectRenderer } from "./components/bisect/bisect-renderer";
import { BulkActionRecapDialog } from "./components/my-mods/bulk-action-recap-dialog";
import { FeatureHintsRenderer } from "./components/feature-hints/feature-hints-renderer";
import { AppSidebar } from "./components/layout/app-sidebar";
import { AppToaster } from "./components/layout/app-toaster";
import { BottomBar } from "./components/layout/bottom-bar";
import { CatalogSyncProgress } from "./components/layout/catalog-sync-progress";
import { GameConfigBanner } from "./components/layout/game-config-banner";
import { GlobalFileDrop } from "./components/layout/global-file-drop";
import { AddModDialog } from "./components/mod-creation/add-mod-dialog";
import { LaunchOverlay } from "./components/layout/launch-overlay";
import { NightlyAdvisoryDialog } from "./components/layout/nightly-advisory-dialog";
import { Titlebar } from "./components/layout/titlebar";
import { WhatsNewDialog } from "./components/layout/whats-new-dialog";
import { WindowResizeHandles } from "./components/layout/window-controls/window-resize-handles";
import { GlobalAudioPlayer } from "./components/global-audio-player";
import ErrorBoundary from "./components/shared/error-boundary";
import { useExternalPluginNotifications } from "./hooks/use-external-plugins";
import { usePageTracking } from "./hooks/use-page-tracking";
import { useServerConnectProgress } from "./hooks/use-server-connect-progress";
import { useWhatsNew } from "./hooks/use-whats-new";
import { useNightlyAdvisoryDialog } from "./lib/nightly-advisory";

export const Layout = ({ children }: { children: React.ReactNode }) => {
  const { pathname } = useLocation();
  const { showWhatsNew, markVersionAsSeen } = useWhatsNew();
  const advisoryOpen = useNightlyAdvisoryDialog(
    (state) => state.stableVersion !== null,
  );
  usePageTracking();
  useExternalPluginNotifications();
  useServerConnectProgress();

  return (
    <>
      <div className='flex h-screen w-screen flex-col overflow-hidden'>
        <SidebarProvider className='flex min-h-0 flex-1 flex-col overflow-hidden'>
          <Titlebar />
          <GameConfigBanner />
          <BisectRenderer />
          <div className='relative flex min-h-0 flex-1 overflow-hidden [--toast-bottom:14px] [[data-floating-bar]_&]:[--toast-bottom:94px]'>
            <AppSidebar />
            <SidebarInset className='flex min-h-0 flex-1 flex-col'>
              <div className='relative z-[2] flex min-h-0 flex-1 flex-col overflow-hidden'>
                <CatalogSyncProgress />
                <ErrorBoundary resetKeys={[pathname]}>
                  <Suspense fallback={<div className='flex-1' />}>
                    {children}
                  </Suspense>
                </ErrorBoundary>
              </div>
            </SidebarInset>
            <LaunchOverlay />
            <AppToaster />
          </div>
          <BottomBar />
        </SidebarProvider>
      </div>
      <GlobalAudioPlayer />
      <FeatureHintsRenderer />
      <GlobalFileDrop />
      <AddModDialog />
      <BulkActionRecapDialog action='disable' />
      <BulkActionRecapDialog action='delete' />

      <Dialog
        onOpenChange={(open) => !open && markVersionAsSeen()}
        open={showWhatsNew && !advisoryOpen}>
        <WhatsNewDialog onClose={markVersionAsSeen} />
      </Dialog>
      <NightlyAdvisoryDialog />
      <WindowResizeHandles />
    </>
  );
};
