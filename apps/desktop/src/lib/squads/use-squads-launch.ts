import { toast } from "@deadlock-mods/ui/components/sonner";
import { useTranslation } from "react-i18next";
import { queueModDownload } from "@/hooks/use-download";
import { downloadManager } from "@/lib/download/manager";
import { getGameBananaCatalogDownloads } from "@/lib/gamebanana-catalog";
import { type LaunchStep, useLaunchProgress } from "@/lib/launch-progress";
import logger from "@/lib/logger";
import { usePersistedStore } from "@/lib/store";
import { ModStatus } from "@/types/mods";
import { activeSyncServerUrl } from "./active-sync-server";
import {
  downloadMissingSkins,
  groupByMember,
  launchMissingAction,
  resolveMissingSkins,
} from "./launch-missing-skins";
import { clearFileChoice, markNeedsFileChoice } from "./file-choice-store";
import { askMissingSkins } from "./missing-skins-prompt";
import { friendPlacedModIds } from "./provenance";
import {
  LAUNCH_RECEPTION_TIMEOUT_MS,
  launchReceptionBudget,
  type MissingSquadSkin,
} from "./reception";
import { leaveRunningForGame } from "./squad-downloads";
import { keepStaleSquadsHudOut } from "./squads-hud-library";
import { useSquadsLaunchProgress } from "./squads-launch-progress";
import type { SquadsLaunchRun } from "./squads-launch.types";
import {
  type FinishSquadsHud,
  useSquadsHudLaunch,
} from "./use-squads-hud-launch";

/** Downloading the skins and putting them on share this budget; putting them on keeps its own share. */
const MISSING_SKINS_BUDGET_MS = 120_000;

const statusOf = (remoteId: string) =>
  usePersistedStore
    .getState()
    .localMods.find((local) => local.remoteId === remoteId)?.status;

type SquadsLaunchOptions = {
  launchId: number;
  /** Aborts once the launch is cancelled; stays aborted. */
  cancelled: AbortSignal;
  /** A vanilla launch loads no mods, so Squads only settles its swaps. */
  modded: boolean;
};

/** Friends' skins this launch starts without. */
type LeftOutSkins = {
  /** How many could not be checked for download. */
  unchecked: number;
  /** Some were not ready in time and go on at the next launch. */
  notReady: boolean;
};

/**
 * The portrait HUD is prepared for any modded launch. Friends' skins and
 * their download prompt require a sync server.
 */
export const useSquadsLaunch = () => {
  const { t } = useTranslation();
  const prepareHud = useSquadsHudLaunch();

  /**
   * Offers to download friends' skins the launch would have put on, then puts
   * them on. Resolves false when the player cancels.
   */
  const offerMissingSkins = async (
    missing: readonly MissingSquadSkin[],
    nextSteps: LaunchStep[],
    launchId: number,
    cancelled: AbortSignal,
    leftOut: LeftOutSkins,
  ): Promise<boolean> => {
    const state = usePersistedStore.getState();
    const progress = useLaunchProgress.getState();
    const squadsProgress = useSquadsLaunchProgress.getState();
    const isCancelled = () => cancelled.aborted;
    const action = launchMissingAction(
      missing.length,
      state.launchMissingSkins,
    );
    if (action === "launch") return true;
    const { skins, unlisted } = await resolveMissingSkins(missing, {
      fetchDownloads: async (remoteId) =>
        (await getGameBananaCatalogDownloads(remoteId)).downloads,
      needsFileChoice: markNeedsFileChoice,
      filesFound: clearFileChoice,
      timeoutMs: LAUNCH_RECEPTION_TIMEOUT_MS,
    });
    if (isCancelled()) return false;
    leftOut.unchecked = unlisted;
    if (skins.length === 0) return true;

    if (action === "ask") {
      // Dialogs replace the checklist.
      progress.clear(launchId);
      const answer = await askMissingSkins(groupByMember(skins));
      if (answer.choice === "cancel" || isCancelled()) return false;
      if (answer.remember) state.setLaunchMissingSkins(answer.choice);
      if (answer.choice === "skip") {
        progress.start(nextSteps, state.getEnabledModsCount());
        return true;
      }
    }

    squadsProgress.reset();
    progress.start(
      ["downloadingSquadSkins", "checkingSquadSkins", ...nextSteps],
      state.getEnabledModsCount(),
    );
    const profileFolder = state.getActiveProfile()?.folderName ?? null;
    const budgetEnds = Date.now() + MISSING_SKINS_BUDGET_MS;
    const waitEnds = new AbortController();
    const budget = setTimeout(
      () => waitEnds.abort(),
      MISSING_SKINS_BUDGET_MS - LAUNCH_RECEPTION_TIMEOUT_MS,
    );
    squadsProgress
      .waitFor(skins.map((skin) => skin.mod.remoteId))
      .addEventListener("abort", () => waitEnds.abort());
    const outcome = await downloadMissingSkins(skins, {
      queue: ({ listed, files, allFiles, mod }) => {
        queueModDownload(listed, files, {
          allFiles,
          profileFolder,
          analyticsEntryPoint: "other",
        });
        // A mod already in the library keeps its failed status until the download starts.
        state.setModStatus(mod.remoteId, ModStatus.Downloading);
      },
      cancel: (remoteId) => downloadManager.cancelDownload(remoteId),
      statusOf,
      subscribe: (onChange) => {
        const stopMods = usePersistedStore.subscribe(onChange);
        cancelled.addEventListener("abort", onChange);
        return () => {
          stopMods();
          cancelled.removeEventListener("abort", onChange);
        };
      },
      cancelled: isCancelled,
      onProgress: squadsProgress.setDownload,
      deadline: waitEnds.signal,
    }).finally(() => clearTimeout(budget));
    if (outcome.cancelled) return false;
    leaveRunningForGame(skins.map((skin) => skin.mod.remoteId));
    logger
      .withMetadata(outcome)
      .info("Downloaded squad skins before the launch");

    progress.advance("checkingSquadSkins");
    if (outcome.downloaded > 0) {
      const placed = await launchReceptionBudget(
        cancelled,
        Math.max(0, budgetEnds - Date.now()),
      ).receive();
      if (isCancelled()) return false;
      squadsProgress.setSkins(placed);
    }
    leftOut.notReady = skins.some(
      (skin) => statusOf(skin.mod.remoteId) !== ModStatus.Installed,
    );
    progress.advance(nextSteps[0] ?? null);
    return true;
  };

  const reportLeftOut = ({ unchecked, notReady }: LeftOutSkins) => {
    const uncheckedText =
      unchecked > 0
        ? t("squadStatus.launch.unlisted", { count: unchecked })
        : undefined;
    if (notReady) {
      toast.warning(t("squadStatus.launch.notReady"), {
        description: uncheckedText,
      });
    } else if (uncheckedText) {
      toast.warning(uncheckedText);
    }
  };

  /** One launch that loads the profile, modded or vanilla. */
  const begin = ({
    launchId,
    cancelled,
    modded,
  }: SquadsLaunchOptions): SquadsLaunchRun => {
    useSquadsLaunchProgress.getState().reset();
    const budget = launchReceptionBudget(cancelled);
    let finishHud: FinishSquadsHud | null = null;
    let leftOut: LeftOutSkins = { unchecked: 0, notReady: false };
    return {
      steps:
        modded && activeSyncServerUrl(usePersistedStore.getState())
          ? ["checkingSquadSkins"]
          : [],
      settle: budget.settle,
      lockedForRoll: () => {
        const state = usePersistedStore.getState();
        return friendPlacedModIds(
          state.friendSkinRecords.filter(
            (record) => record.profileId === state.activeProfileId,
          ),
        );
      },
      receive: async (nextSteps) => {
        if (!modded) return true;
        useLaunchProgress.getState().advance("checkingSquadSkins");
        const outcome = await budget.receive();
        useSquadsLaunchProgress.getState().setSkins(outcome);
        return offerMissingSkins(
          budget.missing(),
          nextSteps,
          launchId,
          cancelled,
          leftOut,
        );
      },
      prepare: async (profileFolder) => {
        if (modded) finishHud = await prepareHud(profileFolder);
      },
      beforeStart: async () => {
        // A squad swap still running must finish before the game starts.
        await budget.settle();
        if (useLaunchProgress.getState().isCancelled(launchId)) return false;
        // Last, so mods enabled by any step before still win over it.
        await finishHud?.();
        if (useLaunchProgress.getState().isCancelled(launchId)) return false;
        reportLeftOut(leftOut);
        // A compatibility review can start the same launch again.
        leftOut = { unchecked: 0, notReady: false };
        return true;
      },
    };
  };

  return {
    begin,
    /** For a launch that loads no squad skins, such as a map: only the icon HUD. */
    prepareHud,
    /** For a launch that skips launch preparation, such as a server join. */
    keepStaleHudOut: keepStaleSquadsHudOut,
  };
};
