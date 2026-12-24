import { invoke } from "@tauri-apps/api/core";
import { useCallback, useRef, useState } from "react";
import {
  type ReinstallOutcome,
  useReinstallMod,
} from "@/hooks/use-reinstall-mod";
import { notifyDesktop } from "@/lib/desktop-notifications";
import { getErrorMessage } from "@/lib/errors";
import i18n from "@/lib/i18n";
import { createLogger } from "@/lib/logger";
import { isLocalMod } from "@/lib/mods/installed-helpers";
import { usePersistedStore } from "@/lib/store";
import { type LocalMod, ModStatus } from "@/types/mods";
import type { KeptChoices } from "@/types/generated/KeptChoices";
import { invokeGuarded } from "@/lib/game-guard";

const logger = createLogger("nuke-reinstall");

export type NukePhase =
  | "idle"
  | "snapshot"
  | "backingUp"
  /** The safety backup failed, so the run stopped before deleting anything. */
  | "backupFailed"
  | "purging"
  | "clearingCache"
  | "clearingState"
  | "reinstalling"
  | "done"
  /** Aborted by an unexpected error - the state is left half-rebuilt. */
  | "failed";

export type NukeModOutcome =
  | "pending"
  | "downloading"
  | "installing"
  | ReinstallOutcome;

export type NukeModEntry = {
  remoteId: string;
  name: string;
  /** Was it installed into the game folder, or only downloaded? */
  wasInstalled: boolean;
  outcome: NukeModOutcome;
  error?: string;
};

export type NukeState = {
  phase: NukePhase;
  /** 0-100 across the whole operation. */
  progress: number;
  currentMod: string | null;
  mods: NukeModEntry[];
  /** Set when the run itself broke down, not just a single mod. */
  error?: string;
  isRunning: boolean;
  cancelRequested: boolean;
};

const notifyFinished = (outcomes: ReinstallOutcome[], total: number) => {
  const count = (wanted: ReinstallOutcome) =>
    outcomes.filter((outcome) => outcome === wanted).length;
  const manual = count("manual");
  const failed = count("failed");
  notifyDesktop({
    title: i18n.t("nuke.notifyFinished"),
    body: [
      i18n.t("nuke.summary", {
        restored: count("restored") + count("downloadedOnly"),
        total,
      }),
      manual > 0 && i18n.t("nuke.summaryManual", { count: manual }),
      failed > 0 && i18n.t("nuke.summaryFailed", { count: failed }),
    ]
      .filter(Boolean)
      .join(" "),
    failed: failed === total,
  });
};

const notifyStopped = (reason: string) =>
  notifyDesktop({
    title: i18n.t("nuke.notifyStopped"),
    body: reason,
    failed: true,
  });

const INITIAL_STATE: NukeState = {
  phase: "idle",
  progress: 0,
  currentMod: null,
  mods: [],
  isRunning: false,
  cancelRequested: false,
};

/**
 * The mod manager's state and the game folder drift apart over time: mods get
 * deleted by hand, installs half-fail, the VPK ledger stops matching reality.
 * This takes the mods the manager *thinks* it has, wipes cache, state and the
 * files on disk, and rebuilds that list from scratch.
 *
 * Missing files are accepted by purge_mod. A rejected purge stops the run
 * before clearing the download cache or persisted state.
 */
export const useNukeReinstall = () => {
  const [state, setState] = useState<NukeState>(INITIAL_STATE);
  const cancelRef = useRef(false);
  /** The pre-nuke records, kept so failed mods can be retried after the run. */
  const targetsRef = useRef<LocalMod[]>([]);
  /** Each mod's fix choice and load-order place, from its purge. */
  const keptChoicesRef = useRef(new Map<string, KeptChoices>());
  const { reinstallMod } = useReinstallMod();

  const patchMod = useCallback(
    (remoteId: string, patch: Partial<NukeModEntry>) => {
      setState((current) => ({
        ...current,
        mods: current.mods.map((entry) =>
          entry.remoteId === remoteId ? { ...entry, ...patch } : entry,
        ),
      }));
    },
    [],
  );

  const requestCancel = useCallback(() => {
    cancelRef.current = true;
    setState((current) => ({ ...current, cancelRequested: true }));
  }, []);

  /**
   * Downloads and installs each target in order. Progress runs from
   * `startUnits` to `totalUnits`, two units (download, install) per mod.
   */
  const reinstallTargets = useCallback(
    async (targets: LocalMod[], startUnits: number, totalUnits: number) => {
      const setProgress = (units: number, fraction = 0) => {
        setState((current) => ({
          ...current,
          progress: Math.min(100, ((units + fraction) / totalUnits) * 100),
        }));
      };

      setState((current) => ({ ...current, phase: "reinstalling" }));
      const outcomes: ReinstallOutcome[] = [];
      for (const [index, mod] of targets.entries()) {
        if (cancelRef.current) {
          logger.info("Nuke & reinstall cancelled by user");
          break;
        }

        setState((current) => ({ ...current, currentMod: mod.name }));
        patchMod(mod.remoteId, { outcome: "pending", error: undefined });
        const modUnits = startUnits + index * 2;

        const result = await reinstallMod(mod, {
          // Files were wiped by the purge phase, or never landed on a retry.
          skipPurge: true,
          keptChoices: keptChoicesRef.current.get(mod.remoteId),
          onStep: (step) => {
            if (step === "purging") {
              return;
            }
            patchMod(mod.remoteId, { outcome: step });
            // The download unit is done once installing starts.
            setProgress(modUnits + (step === "installing" ? 1 : 0));
          },
          onDownloadProgress: (fraction) => setProgress(modUnits, fraction),
        });

        // Both units are settled for this mod, however it turned out.
        setProgress(modUnits + 2);
        outcomes.push(result.outcome);
        patchMod(mod.remoteId, {
          outcome: result.outcome,
          error: result.error,
        });
      }

      setState((current) => ({ ...current, progress: 100 }));
      if (!cancelRef.current) notifyFinished(outcomes, targets.length);
    },
    [reinstallMod, patchMod],
  );

  const run = useCallback(async () => {
    try {
      const store = usePersistedStore.getState();
      const profileFolder = store.getActiveProfile()?.folderName ?? null;

      // Snapshot first: everything below deletes the state we are reading here.
      const snapshot = [...store.localMods];
      const localMods = snapshot.filter(isLocalMod);
      // Restoring in the original install order makes the backend hand out the
      // same pak numbers again, so load order survives the nuke without a
      // separate reorder pass.
      const targets = snapshot
        .filter((mod) => !isLocalMod(mod))
        .sort((a, b) => (a.installOrder ?? 0) - (b.installOrder ?? 0));
      targetsRef.current = targets;
      keptChoicesRef.current = new Map();

      cancelRef.current = false;
      setState({
        ...INITIAL_STATE,
        phase: "snapshot",
        isRunning: true,
        mods: targets.map((mod) => ({
          remoteId: mod.remoteId,
          name: mod.name,
          wasInstalled: mod.status === ModStatus.Installed,
          outcome: "pending",
        })),
      });

      logger
        .withMetadata({
          total: snapshot.length,
          reinstallable: targets.length,
          localMods: localMods.length,
          profileFolder,
        })
        .info("Starting nuke & reinstall");

      // backup + purge + 2 cleanup steps + (download + install) per mod
      const totalUnits = targets.length * 3 + 3;
      let completedUnits = 0;
      const setProgress = (fraction = 0) => {
        setState((current) => ({
          ...current,
          progress: Math.min(
            100,
            ((completedUnits + fraction) / totalUnits) * 100,
          ),
        }));
      };

      // Everything after this deletes files, so a failed backup ends the run here.
      setState((current) => ({ ...current, phase: "backingUp" }));
      try {
        await invoke("create_addons_backup", {
          maxBackups: store.maxBackupCount,
        });
      } catch (error) {
        logger.withError(error).error("Backup before nuke failed");
        notifyStopped(
          i18n.t("nuke.backupFailedBody", { reason: getErrorMessage(error) }),
        );
        setState((current) => ({
          ...current,
          phase: "backupFailed",
          error: getErrorMessage(error),
        }));
        return;
      }
      completedUnits += 1;
      setProgress();

      setState((current) => ({ ...current, phase: "purging" }));
      for (const [index, mod] of targets.entries()) {
        setState((current) => ({ ...current, currentMod: mod.name }));
        try {
          const kept = await invokeGuarded<KeptChoices | null>("purge_mod", {
            modId: mod.remoteId,
            vpks: mod.installedVpks ?? [],
            profileFolder,
          });
          if (kept) keptChoicesRef.current.set(mod.remoteId, kept);
        } catch (error) {
          // Mods purged before this one are already gone; Retry failed must
          // be able to bring them back. The rest are untouched.
          for (const purged of targets.slice(0, index)) {
            patchMod(purged.remoteId, {
              outcome: "failed",
              error: i18n.t("nuke.removedBeforeStop"),
            });
          }
          throw error;
        }
        completedUnits += 1;
        setProgress();
      }
      setState((current) => ({ ...current, currentMod: null }));

      setState((current) => ({ ...current, phase: "clearingCache" }));
      try {
        // Deliberately not clear_all_mods_data: that would also delete local mods,
        // which we cannot download again.
        await invoke<number>("clear_download_cache");
      } catch (error) {
        logger
          .withError(error)
          .warn("Failed to clear download cache during nuke");
      }
      completedUnits += 1;
      setProgress();

      setState((current) => ({ ...current, phase: "clearingState" }));
      usePersistedStore.getState().nukeModsState(
        localMods.map((m) => m.remoteId),
        store.activeProfileId,
      );
      completedUnits += 1;
      setProgress();

      await reinstallTargets(targets, completedUnits, totalUnits);

      logger.info("Nuke & reinstall finished");
    } catch (error) {
      logger.withError(error).error("Nuke & reinstall failed");
      notifyStopped(getErrorMessage(error));
      setState((current) => ({
        ...current,
        phase: "failed",
        error: getErrorMessage(error),
      }));
    } finally {
      // Whatever went wrong, the dialog must never stay stuck on "running".
      setState((current) => ({
        ...current,
        phase:
          current.phase === "failed" || current.phase === "backupFailed"
            ? current.phase
            : "done",
        currentMod: null,
        isRunning: false,
      }));
    }
  }, [reinstallTargets, patchMod]);

  const retryFailed = useCallback(async () => {
    const failedIds = new Set(
      state.mods
        .filter((entry) => entry.outcome === "failed")
        .map((entry) => entry.remoteId),
    );
    const targets = targetsRef.current.filter((mod) =>
      failedIds.has(mod.remoteId),
    );
    if (targets.length === 0) {
      return;
    }

    cancelRef.current = false;
    setState((current) => ({
      ...current,
      isRunning: true,
      cancelRequested: false,
      progress: 0,
      error: undefined,
    }));
    logger
      .withMetadata({ count: targets.length })
      .info("Retrying failed nuke reinstalls");

    try {
      await reinstallTargets(targets, 0, targets.length * 2);
    } catch (error) {
      logger.withError(error).error("Retrying failed reinstalls failed");
      notifyStopped(getErrorMessage(error));
      setState((current) => ({
        ...current,
        phase: "failed",
        error: getErrorMessage(error),
      }));
    } finally {
      setState((current) => ({
        ...current,
        phase: current.phase === "failed" ? "failed" : "done",
        currentMod: null,
        isRunning: false,
      }));
    }
  }, [state.mods, reinstallTargets]);

  return { state, run, requestCancel, retryFailed };
};
