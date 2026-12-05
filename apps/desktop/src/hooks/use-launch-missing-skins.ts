import { toast } from "@deadlock-mods/ui/components/sonner";
import { useTranslation } from "react-i18next";
import { queueModDownload } from "@/hooks/use-download";
import { downloadManager } from "@/lib/download/manager";
import { getGameBananaCatalogDownloads } from "@/lib/gamebanana-catalog";
import { type LaunchStep, useLaunchProgress } from "@/lib/launch-progress";
import logger from "@/lib/logger";
import {
  downloadMissingSkins,
  groupByMember,
  launchMissingAction,
  resolveMissingSkins,
} from "@/lib/squads/launch-missing-skins";
import { askMissingSkins } from "@/lib/squads/missing-skins-prompt";
import {
  clearFileChoice,
  LAUNCH_RECEPTION_TIMEOUT_MS,
  launchReceptionBudget,
  markNeedsFileChoice,
  type MissingSquadSkin,
} from "@/lib/squads/reception";
import { usePersistedStore } from "@/lib/store";
import { ModStatus } from "@/types/mods";

/** Downloading the skins and putting them on share this budget; putting them on keeps its own share. */
const MISSING_SKINS_BUDGET_MS = 120_000;

const statusOf = (remoteId: string) =>
  usePersistedStore
    .getState()
    .localMods.find((local) => local.remoteId === remoteId)?.status;

/**
 * Before a modded launch, offers to download friends' skins the launch would
 * have put on, then puts them on. Resolves false when the player cancels.
 */
export const useLaunchMissingSkins = () => {
  const { t } = useTranslation();

  return async (
    missing: readonly MissingSquadSkin[],
    nextSteps: LaunchStep[],
    launchId: number,
    cancelled: AbortSignal,
  ): Promise<boolean> => {
    const state = usePersistedStore.getState();
    const progress = useLaunchProgress.getState();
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
    if (unlisted > 0) {
      toast.warning(t("squadStatus.launch.unlisted", { count: unlisted }));
    }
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
    progress
      .waitForSquadSkins(skins.map((skin) => skin.mod.remoteId))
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
      onProgress: progress.setSquadDownload,
      deadline: waitEnds.signal,
    }).finally(() => clearTimeout(budget));
    if (outcome.cancelled) return false;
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
      progress.setSquadSkins(placed);
      if (placed.kind === "placed") {
        toast.success(t("squadStatus.launch.toast", { count: placed.count }));
      }
    }
    if (
      skins.some((skin) => statusOf(skin.mod.remoteId) !== ModStatus.Installed)
    ) {
      toast.warning(t("squadStatus.launch.notReady"));
    }
    progress.advance(nextSteps[0] ?? null);
    return true;
  };
};
