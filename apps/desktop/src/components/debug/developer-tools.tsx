import { Button } from "@deadlock-mods/ui/components/button";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { TrashIcon } from "@deadlock-mods/ui/icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { WipeCatalogResult } from "@/components/debug/wipe-catalog-result";
import { useConfirm } from "@/components/providers/alert-dialog";
import { InlineMessage } from "@/components/shared/inline-message";
import { useWipeLocalCatalog } from "@/hooks/use-gamebanana-catalog-sync";
import {
  MATCH_SYNC_STATUS_KEY,
  type MatchSyncStatus,
  useMatchSync,
} from "@/hooks/use-match-sync";
import { useMatchSyncToggle } from "@/hooks/use-match-sync-toggle";
import { useOnboarding } from "@/hooks/use-onboarding";
import { useWhatsNew } from "@/hooks/use-whats-new";
import { getErrorMessage } from "@/lib/errors";
import logger from "@/lib/logger";
import { useNightlyAdvisoryDialog } from "@/lib/nightly-advisory";
import { isMatchSyncBuilt } from "@/lib/runtime-bootstrap";
import { usePersistedStore } from "@/lib/store";

export const DeveloperTools = () => {
  const { t } = useTranslation();
  const clearMods = usePersistedStore((s) => s.clearMods);
  const setHasCompletedOnboarding = usePersistedStore(
    (s) => s.setHasCompletedOnboarding,
  );
  const updateTelemetrySettings = usePersistedStore(
    (s) => s.updateTelemetrySettings,
  );
  const hasSeenTelemetryPrompt = usePersistedStore(
    (s) => s.telemetrySettings.hasSeenTelemetryPrompt,
  );
  const { showOnboarding } = useOnboarding();
  const { reset: resetWhatsNew } = useWhatsNew();
  const showNightlyAdvisory = useNightlyAdvisoryDialog((state) => state.show);
  const [expanded, setExpanded] = useState(false);
  const localMods = usePersistedStore((s) => s.localMods);
  const confirm = useConfirm();
  const wipeCatalog = useWipeLocalCatalog();
  const queryClient = useQueryClient();
  const { status: matchSyncStatus, setConsent, setEnabled } = useMatchSync();
  // Onboarding and the status change in one render, so the existing-user
  // notice never sees a fresh config while onboarding still reads as done.
  const simulateMatchSync = useMutation({
    mutationFn: async (scenario: "newInstall" | "update") => {
      await invoke("debug_reset_match_sync_config");
      const status = await invoke<MatchSyncStatus>("get_match_sync_status");
      queryClient.setQueryData(MATCH_SYNC_STATUS_KEY, status);
      if (scenario === "newInstall") {
        setHasCompletedOnboarding(false);
      } else {
        usePersistedStore.setState({ matchSyncPromptDismissed: false });
      }
    },
    meta: { skipGlobalErrorHandler: true },
    onError: (error, scenario) => {
      logger
        .withMetadata({ scenario })
        .withError(error)
        .error("Failed to simulate match sync");
    },
  });
  // No status forces the consent dialog even if consent was already given.
  const triggerMatchSyncConsent = useMatchSyncToggle({
    status: undefined,
    setConsent,
    setEnabled,
  });

  const clearModsState = async () => {
    if (
      !(await confirm({
        title: t("debug.confirmClearModsState"),
        body: t("debug.clearModsStateDescription"),
        actionButton: t("debug.clearModsState"),
        cancelButton: t("common.cancel"),
        tone: "destructive",
      }))
    ) {
      return;
    }
    clearMods();
    toast.success(t("debug.modsStateCleared"));
  };

  return (
    <div className='divide-y text-sm'>
      <section className='space-y-3 pb-6'>
        <h2 className='font-semibold text-base'>{t("debug.prompts")}</h2>
        <div className='flex flex-wrap gap-2'>
          <Button variant='outline' onClick={() => toast(t("debug.sample"))}>
            {t("debug.toast")}
          </Button>
          <Button
            onClick={() => setHasCompletedOnboarding(false)}
            variant='outline'
            disabled={showOnboarding}>
            {t("debug.triggerOnboarding")}
          </Button>
          <Button
            onClick={() =>
              updateTelemetrySettings({
                hasSeenTelemetryPrompt: false,
                analyticsEnabled: false,
              })
            }
            variant='outline'
            disabled={!hasSeenTelemetryPrompt}>
            {t("debug.resetTelemetryConsent")}
          </Button>

          <Button onClick={resetWhatsNew} variant='outline'>
            {t("debug.resetWhatsNew")}
          </Button>
          <Button onClick={() => showNightlyAdvisory("2.3")} variant='outline'>
            {t("debug.previewNightlyAdvisory")}
          </Button>
        </div>
      </section>
      {isMatchSyncBuilt() && (
        <section className='space-y-3 py-6'>
          <h2 className='font-semibold text-base'>{t("debug.matchSync")}</h2>
          {matchSyncStatus && (
            <p className='text-muted-foreground'>
              {t(matchSyncStatus.enabled ? "debug.syncOn" : "debug.syncOff")}
              {", "}
              {t(
                matchSyncStatus.consentAccepted
                  ? "debug.consentGiven"
                  : "debug.consentMissing",
              )}
            </p>
          )}
          <div className='flex flex-wrap gap-2'>
            <Button
              onClick={() => void triggerMatchSyncConsent(true)}
              variant='outline'>
              {t("debug.triggerMatchSyncConsent")}
            </Button>
            <Button
              onClick={() => simulateMatchSync.mutate("newInstall")}
              variant='outline'
              disabled={simulateMatchSync.isPending}>
              {t("debug.simulateMatchSyncNewInstall")}
            </Button>
            <Button
              onClick={() => simulateMatchSync.mutate("update")}
              variant='outline'
              disabled={simulateMatchSync.isPending}>
              {t("debug.simulateMatchSyncUpdate")}
            </Button>
          </div>
          {simulateMatchSync.isError && (
            <InlineMessage
              description={getErrorMessage(simulateMatchSync.error)}
              title={t("debug.simulateMatchSyncFailed")}
            />
          )}
        </section>
      )}
      <details
        className='py-5'
        onToggle={(event) => setExpanded(event.currentTarget.open)}>
        <summary className='cursor-pointer font-semibold text-base'>
          {t("debug.inspect")}
        </summary>
        {expanded && (
          <pre className='mt-3 max-h-80 overflow-auto rounded-md border bg-card p-4 text-xs select-text'>
            {JSON.stringify(localMods, null, 2)}
          </pre>
        )}
      </details>
      <section className='space-y-3 pt-6'>
        <h2 className='font-semibold text-base'>{t("debug.reset")}</h2>
        <div className='flex flex-wrap gap-2'>
          <Button onClick={clearModsState} variant='destructive'>
            <TrashIcon className='h-4 w-4 mr-2' />
            {t("debug.clearModsState")}
          </Button>
          <Button
            onClick={() => void wipeCatalog.requestWipe()}
            variant='destructive'
            disabled={wipeCatalog.pending}>
            <TrashIcon className='h-4 w-4 mr-2' />
            {t("debug.wipeCatalog")}
          </Button>
        </div>
        <WipeCatalogResult status={wipeCatalog.status} />
      </section>
    </div>
  );
};
