import { useGameRunningQuery } from "@/hooks/use-game-running";
import { setRecentCrashReport } from "@/lib/launch-health/crash-suspect";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { useMutation } from "@tanstack/react-query";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { describeCrash } from "@/components/launch-health/format";
import { useRemovePerfConfig } from "@/hooks/performance/use-perf-mutations";
import { analytics } from "@/lib/analytics";
import {
  notifyDesktop,
  withdrawDesktopNotification,
} from "@/lib/desktop-notifications";
import { invokeGuarded, isGameRunningError } from "@/lib/game-guard";
import {
  SESSION_ENDED_EVENT,
  SESSION_STARTED_EVENT,
  acknowledgeSession,
  getPendingSessionReports,
  recordClientFingerprint,
  setSessionTrackingEnabled,
} from "@/lib/launch-health/api";
import { buildClientFingerprint } from "@/lib/launch-health/client-fingerprint";
import {
  type CrashCheckPrompt,
  planReports,
} from "@/lib/launch-health/evaluate";
import { updateOutdatedMods } from "@/lib/launch-health/outdated-mods";
import type {
  ClientModRef,
  SessionAckOutcome,
  SessionReport,
  SessionStartedEvent,
} from "@/lib/launch-health/types";
import logger from "@/lib/logger";
import { startedSilently } from "@/lib/runtime-bootstrap";
import { revealWindow } from "@/lib/silent-launch";
import { ADDONS_CHANGED_EVENT } from "@/lib/mods/missing-vpks";
import { usePersistedStore } from "@/lib/store";
import { flushPendingWrites } from "@/lib/store/storage";
import { ModStatus } from "@/types/mods";

const NOTIFICATION_KEY = "crash-check";

const NO_MODS: ReadonlySet<string> = new Set();

/** What to undo before launching again after a crash. */
export type RelaunchFix =
  | { kind: "turnOffConfig" }
  | { kind: "disableMod"; mod: ClientModRef };

/**
 * The backend drops the report for good, so it is told only once the store has
 * saved what the report changed. An unsaved one comes back at the next start.
 */
const dropSavedReport = async (
  sessionId: string,
  outcome: SessionAckOutcome,
) => {
  if (await flushPendingWrites()) {
    await acknowledgeSession(sessionId, outcome);
  } else {
    logger
      .withMetadata({ sessionId, outcome })
      .warn("Kept a game session report whose outcome was not saved");
  }
};

const acknowledge = (sessionId: string, outcome: SessionAckOutcome) => {
  usePersistedStore.getState().markSessionAcknowledged(sessionId);
  void dropSavedReport(sessionId, outcome).catch((error) => {
    logger
      .withMetadata({ sessionId, outcome })
      .withError(error)
      .warn("Failed to acknowledge game session");
  });
};

const attachClientFingerprint = (sessionId: string | null) => {
  const state = usePersistedStore.getState();
  const data = buildClientFingerprint(
    state.getActiveProfile(),
    state.localMods,
    state.isModEnabledInCurrentProfile,
  );
  if (!data) return;
  void recordClientFingerprint(sessionId, data).catch((error) => {
    logger.withError(error).warn("Failed to record the launch fingerprint");
  });
};

/**
 * Watches finished game sessions. A normal one becomes the baseline; an early
 * abnormal exit with changes since that baseline becomes a prompt with undo
 * actions. Mounted once, by the launch health renderer.
 */
export const useCrashCheck = () => {
  const { t } = useTranslation();
  const active = usePersistedStore((state) => state.crashCheckEnabled);
  const setCrashCheckEnabled = usePersistedStore(
    (state) => state.setCrashCheckEnabled,
  );
  const gamePath = usePersistedStore((state) => state.gamePath);
  const {
    mutate: removePerfConfig,
    mutateAsync: removePerfConfigAsync,
    isPending: turningOffConfig,
  } = useRemovePerfConfig();

  const { data: gameRunning = false } = useGameRunningQuery(
    active && !!gamePath,
  );

  const [prompt, setPrompt] = useState<CrashCheckPrompt | null>(null);
  const [presented, setPresented] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [optOut, setOptOut] = useState(false);
  const [configTurnedOff, setConfigTurnedOff] = useState(false);
  const [disabledModIds, setDisabledModIds] = useState(NO_MODS);
  const [failedModId, setFailedModId] = useState<string | null>(null);
  const promptRef = useRef<CrashCheckPrompt | null>(null);

  const markDisabled = (modIds: string[]) =>
    setDisabledModIds((ids) => new Set([...ids, ...modIds]));

  const disableMods = useMutation({
    meta: { skipGlobalErrorHandler: true },
    mutationFn: async (mods: ClientModRef[]) => {
      const state = usePersistedStore.getState();
      // The user can switch profiles while a mod is being disabled.
      const profileId = state.activeProfileId;
      const profileFolder = state.getActiveProfile()?.folderName ?? null;
      const ids = new Set(mods.map((mod) => mod.remoteId));
      const targets = state.localMods.filter(
        (mod) =>
          ids.has(mod.remoteId) &&
          mod.status === ModStatus.Installed &&
          state.isModEnabledInCurrentProfile(mod.remoteId),
      );
      for (const mod of targets) {
        try {
          await invokeGuarded("uninstall_mod", {
            modId: mod.remoteId,
            vpks: mod.installedVpks ?? [],
            profileFolder,
          });
        } catch (error) {
          setFailedModId(mod.remoteId);
          throw error;
        }
        state.setModStatus(mod.remoteId, ModStatus.Downloaded, profileId);
        state.setModEnabledInProfile(profileId, mod.remoteId, false);
        markDisabled([mod.remoteId]);
      }
    },
    onSuccess: (_, mods) => {
      // Includes the ones that were already off.
      markDisabled(mods.map((mod) => mod.remoteId));
      analytics.track("crash_check_action", { action: "disable_mods" });
    },
    onError: (error) => {
      if (isGameRunningError(error)) return;
      logger
        .withError(error)
        .error("Disabling mods from the crash check failed");
      // The dialog was closed before this failed.
      if (!promptRef.current)
        toast.error(t("launchHealth.toasts.disableFailed"));
    },
  });
  const { reset: resetDisableMods, mutateAsync: disableModsAsync } =
    disableMods;
  const disableFailedFor = (mods: ClientModRef[]) =>
    disableMods.isError &&
    !isGameRunningError(disableMods.error) &&
    mods.some((mod) => mod.remoteId === failedModId);

  const show = useCallback(
    (next: CrashCheckPrompt) => {
      setRecentCrashReport(next.report.crashSuspect ? next.report : null);
      promptRef.current = next;
      setPrompt(next);
      setPresented(false);
      setDialogOpen(false);
      setOptOut(false);
      setConfigTurnedOff(false);
      setDisabledModIds(NO_MODS);
      resetDisableMods();
      const { title, description } = describeCrash(t, next);
      notifyDesktop({ key: NOTIFICATION_KEY, title, body: description });
    },
    [resetDisableMods, t],
  );

  const clear = useCallback(() => {
    withdrawDesktopNotification(NOTIFICATION_KEY);
    promptRef.current = null;
    setPrompt(null);
    setPresented(false);
    setDialogOpen(false);
  }, []);

  // A prompt that arrives while Deadlock runs again (restarted before the
  // crash was noticed) waits until the game closes.
  useEffect(() => {
    if (!prompt || presented || gameRunning) return;
    setPresented(true);
    const opensDialog = prompt.decision.presentation === "dialog";
    setDialogOpen(opensDialog);
    if (opensDialog && startedSilently()) void revealWindow();
    analytics.track("crash_check_shown", {
      classification:
        prompt.report.classification === "crash" ? "crash" : "ambiguous",
      change_count: prompt.decision.changes.length,
      uptime_seconds: prompt.report.uptimeSecs ?? undefined,
    });
  }, [prompt, presented, gameRunning]);

  const handleReports = useCallback(
    (reports: SessionReport[]) => {
      const state = usePersistedStore.getState();
      // Bisect launches run with mods deliberately off: a crash answers the
      // round, and none of them may become the baseline.
      if (state.bisectSession) {
        const acknowledged = new Set(state.acknowledgedSessionIds);
        for (const report of reports) {
          if (acknowledged.has(report.sessionId)) continue;
          if (report.classification === "crash") state.noteBisectCrash();
          acknowledge(report.sessionId, "ignored");
        }
        return;
      }
      const acknowledgedIds = new Set(state.acknowledgedSessionIds);
      state.setOutdatedMods(
        updateOutdatedMods(
          state.outdatedMods,
          reports.filter((report) => !acknowledgedIds.has(report.sessionId)),
        ),
      );
      const shown = promptRef.current;
      const plan = planReports(
        reports.filter(
          (report) => report.sessionId !== shown?.report.sessionId,
        ),
        state.lastNormalFingerprint,
        acknowledgedIds,
      );
      if (plan.newBaseline) {
        state.setLastNormalFingerprint(plan.newBaseline);
        setRecentCrashReport(null);
      }
      for (const { sessionId, outcome } of plan.acknowledgements) {
        acknowledge(sessionId, outcome);
      }
      // A newer crash, or a normal session since, makes the open one stale.
      if (shown && (plan.prompt || plan.newBaseline)) {
        acknowledge(shown.report.sessionId, "superseded");
        clear();
      }
      if (plan.prompt) show(plan.prompt);
    },
    [clear, show],
  );

  useEffect(() => {
    if (!active) setRecentCrashReport(null);
    void setSessionTrackingEnabled(active).catch((error) => {
      logger.withError(error).warn("Failed to sync the crash check setting");
    });
  }, [active]);

  useEffect(() => {
    if (!active) return;
    let disposed = false;
    const stops: UnlistenFn[] = [];
    const keep = (stop: UnlistenFn) => {
      if (disposed) stop();
      else stops.push(stop);
    };
    // Sessions that end before the pending reports are read wait for them, so
    // an older report can't overrule a newer one.
    let endedEarly: SessionReport[] | null = [];
    // A session that was already running when the app started.
    attachClientFingerprint(null);
    // Pending reports are read only once the listeners are live, so a session
    // that ends in between isn't missed until the next start.
    void Promise.all([
      listen(ADDONS_CHANGED_EVENT, () => setRecentCrashReport(null)).then(keep),
      listen<SessionReport>(SESSION_ENDED_EVENT, ({ payload }) => {
        if (endedEarly) endedEarly.push(payload);
        else handleReports([payload]);
      }).then(keep),
      listen<SessionStartedEvent>(SESSION_STARTED_EVENT, (event) => {
        setRecentCrashReport(null);
        withdrawDesktopNotification(NOTIFICATION_KEY);
        attachClientFingerprint(event.payload.sessionId);
      }).then(keep),
    ])
      .then(() => (disposed ? [] : getPendingSessionReports()))
      .catch((error): SessionReport[] => {
        logger.withError(error).warn("Failed to load finished game sessions");
        return [];
      })
      .then((pending) => {
        const reports = new Map(
          [...pending, ...(endedEarly ?? [])].map((report) => [
            report.sessionId,
            report,
          ]),
        );
        endedEarly = null;
        if (!disposed) handleReports([...reports.values()]);
      });
    return () => {
      disposed = true;
      for (const stop of stops) stop();
    };
  }, [active, handleReports]);

  /** Ends the prompt; every way out goes through here. */
  const resolve = useCallback(
    (outcome: SessionAckOutcome) => {
      const current = promptRef.current;
      if (!current) return;
      acknowledge(current.report.sessionId, outcome);
      if (outcome === "closedByUser") {
        usePersistedStore
          .getState()
          .setLastNormalFingerprint(current.report.fingerprint);
      }
      if (optOut) {
        setCrashCheckEnabled(false);
        analytics.track("crash_check_action", { action: "opt_out" });
      }
      clear();
    },
    [clear, optOut, setCrashCheckEnabled],
  );

  const markConfigTurnedOff = useCallback(() => {
    setConfigTurnedOff(true);
    analytics.track("crash_check_action", { action: "turn_off_config" });
  }, []);

  // The remove mutation reports its own failures.
  const turnOffConfig = useCallback(() => {
    removePerfConfig(
      { entryPoint: "crash_check" },
      { onSuccess: markConfigTurnedOff },
    );
  }, [markConfigTurnedOff, removePerfConfig]);

  /** Returns the report to relaunch for, or `null` once the prompt is gone. */
  const prepareRelaunch = useCallback(
    async (fix: RelaunchFix | null): Promise<SessionReport | null> => {
      const current = promptRef.current;
      if (!current) return null;
      if (fix?.kind === "turnOffConfig") {
        await removePerfConfigAsync({ entryPoint: "crash_check" });
        markConfigTurnedOff();
      } else if (fix?.kind === "disableMod") {
        await disableModsAsync([fix.mod]);
      }
      // Dismissed, or replaced by a newer crash, while the fix was applied.
      if (promptRef.current !== current) return null;
      analytics.track("crash_check_action", { action: "relaunch" });
      resolve("actedOn");
      return current.report;
    },
    [disableModsAsync, markConfigTurnedOff, removePerfConfigAsync, resolve],
  );

  const closedByUser = useCallback(() => {
    analytics.track("crash_check_action", { action: "closed_by_user" });
    resolve("closedByUser");
  }, [resolve]);

  const dismiss = useCallback(() => {
    analytics.track("crash_check_action", { action: "dismiss" });
    resolve(
      configTurnedOff || disabledModIds.size > 0 ? "actedOn" : "dismissed",
    );
  }, [configTurnedOff, disabledModIds, resolve]);

  const openDialog = useCallback(() => setDialogOpen(true), []);

  return {
    prompt: presented ? prompt : null,
    gameRunning,
    dialogOpen,
    openDialog,
    optOut,
    setOptOut,
    configTurnedOff,
    disabledModIds,
    turnOffConfig,
    turningOffConfig,
    disableMods,
    disableFailedFor,
    prepareRelaunch,
    closedByUser,
    dismiss,
  };
};

export type CrashCheck = ReturnType<typeof useCrashCheck>;
