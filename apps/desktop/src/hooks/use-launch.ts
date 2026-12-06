import { analytics, captureMilestone } from "@/lib/analytics";
import { failureOutcome } from "@/lib/analytics/client";
import { isTauriError } from "@/types/tauri";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useTranslation } from "react-i18next";
import { useStartGame } from "@/components/providers/launch-repair";
import { useConfirm } from "@/components/providers/alert-dialog";
import { MOD_PATHS_KEY } from "@/hooks/use-game-config-alert";
import { useCompatibilityReview } from "@/components/providers/compatibility-review";
import { stopHeroDetection } from "@/hooks/use-hero-detection";
import { useLaunchFixes } from "@/hooks/use-launch-fixes";
import { useLaunchMissingSkins } from "@/hooks/use-launch-missing-skins";
import { SKIN_MODEL_PREVIEW_QUERY_KEY } from "@/hooks/use-skin-model-preview";
import { useSquadsHudLaunch } from "@/hooks/use-squads-hud";
import { scheduleSquadsHudCleanup } from "@/lib/squads/squads-hud-library";
import {
  launchRandomizerStep,
  useLaunchRandomizer,
} from "@/hooks/use-launch-randomizer";
import { releaseFoundryArchives } from "@/lib/foundry";
import { restoreProfileGameinfo } from "@/lib/gameinfo";
import { pauseGameinfoAutoReset } from "@/lib/gameinfo-auto-reset";
import { flushFoundryModels } from "@/lib/model-assets";
import { getLaunchErrorMessage } from "@/lib/launch-error";
import { type LaunchStep, useLaunchProgress } from "@/lib/launch-progress";
import { launchWithCompatibilityReview } from "@/lib/launch-with-compatibility-review";
import logger from "@/lib/logger";
import { activeSyncServerUrl } from "@/lib/squads/active-sync-server";
import { launchReceptionBudget } from "@/lib/squads/reception";
import { usePersistedStore } from "@/lib/store";
import { getAdditionalArgs } from "@/lib/launch-options";
import { ModStatus } from "@/types/mods";
import { invokeGuarded } from "@/lib/game-guard";

// The game is already running when the last step finishes, so the finished
// checklist only stays up long enough to read.
const FINISHED_STEPS_MS = 1200;

const BACKEND_TAIL: LaunchStep[] = [
  "applyingPerformance",
  "openingSteam",
  "waitingForGame",
];

export const useLaunch = () => {
  const { t } = useTranslation();
  const settings = usePersistedStore((s) => s.settings);
  const getActiveProfile = usePersistedStore((s) => s.getActiveProfile);
  const localMods = usePersistedStore((s) => s.localMods);
  const isModEnabledInCurrentProfile = usePersistedStore(
    (s) => s.isModEnabledInCurrentProfile,
  );
  const setModStatus = usePersistedStore((s) => s.setModStatus);
  const setModEnabledInCurrentProfile = usePersistedStore(
    (s) => s.setModEnabledInCurrentProfile,
  );
  const clearLastJoin = usePersistedStore((s) => s.clearLastJoin);
  const setLastLaunchVanilla = usePersistedStore((s) => s.setLastLaunchVanilla);
  const toggleSetting = usePersistedStore((s) => s.toggleSetting);
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const startGame = useStartGame();
  const { randomize } = useLaunchRandomizer();
  const reviewCompatibility = useCompatibilityReview();
  const prepareModFixes = useLaunchFixes();
  const offerMissingSkins = useLaunchMissingSkins();
  const prepareSquadsHud = useSquadsHudLaunch();
  const {
    begin: beginLaunch,
    finish: finishLaunch,
    start: startProgress,
    setModCount,
    setSquadSkins,
    advance,
    clear,
  } = useLaunchProgress();
  const launchVanillaNoArgs =
    settings?.["launch-vanilla-no-args"]?.enabled ?? false;
  const mapModsLaunchWarning =
    settings?.["map-mods-launch-warning"]?.enabled ?? true;

  // A macrotask, so React commits the `begin` update and the skins page stops
  // rendering the preview: unmounting the viewer is what drops the decoded hero
  // from this renderer. Archives are cleared after the decodes settle, so a
  // decode still opening pak01 cannot cache it again for the roll.
  const releasePreviewBeforeLaunch = async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    queryClient.removeQueries({ queryKey: SKIN_MODEL_PREVIEW_QUERY_KEY });
    await flushFoundryModels();
    await releaseFoundryArchives();
  };

  const checkMapCommandInAutoexec = async () => {
    try {
      const mapName = await invoke<string | null>(
        "get_map_command_from_autoexec",
      );
      if (!mapName) return;

      const shouldRemove = await confirm({
        title: t("warnings.mapCommandInAutoexec.title"),
        body: t("warnings.mapCommandInAutoexec.body", { mapName }),
        actionButton: t("warnings.mapCommandInAutoexec.removeAndLaunch"),
        cancelButton: t("warnings.mapCommandInAutoexec.launchAnyway"),
      });

      if (shouldRemove) {
        await invoke("remove_map_command_from_autoexec");
      }
    } catch {
      // Autoexec check is best-effort; don't block game launch
    }
  };

  const disableInstalledMapMods = async () => {
    const installedMapMods = localMods.filter(
      (mod) =>
        mod.isMap &&
        mod.status === ModStatus.Installed &&
        isModEnabledInCurrentProfile(mod.remoteId),
    );

    if (installedMapMods.length === 0) return;

    const modNames = installedMapMods.map((mod) => mod.name).join(", ");

    const shouldDisable = await confirm({
      title: t("warnings.mapModsInstalled.title"),
      body: t("warnings.mapModsInstalled.body", { modNames }),
      actionButton: t("warnings.mapModsInstalled.disableAndLaunch"),
      cancelButton: t("warnings.mapModsInstalled.launchAnyway"),
      dontShowAgain: {
        label: t("warnings.mapModsInstalled.dontShowAgain"),
        onChecked: () =>
          toggleSetting(
            "map-mods-launch-warning",
            {
              id: "map-mods-launch-warning",
              key: "",
              value: "",
              type: "boolean",
              description: t("settings.mapModsLaunchWarningDescription"),
              enabled: true,
              createdAt: new Date(),
              updatedAt: new Date(),
            },
            false,
          ),
      },
    });

    if (shouldDisable) {
      const activeProfile = getActiveProfile();
      const profileFolder = activeProfile?.folderName ?? null;

      for (const mapMod of installedMapMods) {
        await invokeGuarded("uninstall_mod", {
          modId: mapMod.remoteId,
          vpks: mapMod.installedVpks ?? [],
          profileFolder,
        });
        setModStatus(mapMod.remoteId, ModStatus.Downloaded);
        setModEnabledInCurrentProfile(mapMod.remoteId, false);
      }
    }
  };

  const runLaunch = async (vanilla: boolean, launchId: number) => {
    const clearProgress = () => clear(launchId);
    const isCancelled = () =>
      useLaunchProgress.getState().isCancelled(launchId);
    const cancel = new AbortController();
    const stopWatchingCancel = useLaunchProgress.subscribe((state) => {
      if (state.isCancelled(launchId)) cancel.abort();
    });
    const attempt = analytics.start("game_launch", {
      launch_mode: vanilla ? "vanilla" : "modded",
    });
    const resumeAutoReset = pauseGameinfoAutoReset();
    // A HUD prepared for a game that never started must not wait for a close.
    let squadsHudUnstarted = false;
    try {
      await checkMapCommandInAutoexec();
      if (mapModsLaunchWarning) {
        await disableInstalledMapMods();
      }
      let modCount = vanilla
        ? 0
        : usePersistedStore.getState().getEnabledModsCount();
      const backendSteps: LaunchStep[] = vanilla
        ? ["disablingMods", ...BACKEND_TAIL]
        : [
            "verifyingMods",
            "checkingCompatibility",
            "writingSearchPaths",
            ...BACKEND_TAIL,
          ];
      // A vanilla launch loads no mods, so there is nothing to roll.
      const randomizerStep = vanilla
        ? null
        : launchRandomizerStep(usePersistedStore.getState());
      const preparingSteps: LaunchStep[] = randomizerStep
        ? [randomizerStep]
        : [];
      if (!vanilla && activeSyncServerUrl(usePersistedStore.getState())) {
        preparingSteps.push("checkingSquadSkins");
      }
      startProgress([...preparingSteps, ...backendSteps], modCount);
      await releasePreviewBeforeLaunch();
      if (isCancelled()) {
        clearProgress();
        logger.info("Launch cancelled before the roll");
        attempt.finish("cancelled");
        return;
      }
      const squadSkins = launchReceptionBudget(cancel.signal);
      await squadSkins.settle();
      if (randomizerStep) {
        await randomize();
      }
      if (!vanilla) {
        advance("checkingSquadSkins");
        const outcome = await squadSkins.receive();
        setSquadSkins(outcome);
        if (outcome.kind === "placed") {
          toast.success(
            t("squadStatus.launch.toast", { count: outcome.count }),
          );
        }
        if (
          !(await offerMissingSkins(
            squadSkins.missing(),
            backendSteps,
            launchId,
            cancel.signal,
          ))
        ) {
          clearProgress();
          logger.info("Launch cancelled at the missing squad skins prompt");
          attempt.finish("cancelled");
          return;
        }
        modCount = usePersistedStore.getState().getEnabledModsCount();
        setModCount(modCount);
      }
      if (isCancelled()) {
        clearProgress();
        logger.info("Launch cancelled before the mod fix prompt");
        attempt.finish("cancelled");
        return;
      }

      const activeProfile = getActiveProfile();
      const profileFolder = vanilla
        ? null
        : (activeProfile?.folderName ?? null);

      // After squad skins, which may add mods the HUD must load after.
      squadsHudUnstarted = !vanilla;
      const finishSquadsHud = vanilla
        ? null
        : await prepareSquadsHud(profileFolder);

      // Dialogs replace the checklist; starting the game brings it back.
      if (!vanilla && !(await prepareModFixes(profileFolder, clearProgress))) {
        clearProgress();
        logger.info("Launch cancelled at the mod fix prompt");
        attempt.finish("cancelled");
        return;
      }

      if (await restoreProfileGameinfo(profileFolder)) {
        clearLastJoin();
      }

      stopHeroDetection();

      const unlistenProgress = await listen<LaunchStep>(
        "launch-progress",
        (event) => advance(event.payload),
      );

      let launched = false;
      try {
        const args = {
          vanilla,
          additionalArgs:
            vanilla && launchVanillaNoArgs ? "" : await getAdditionalArgs(),
          profileFolder,
        };
        launched = await launchWithCompatibilityReview(
          async () => {
            if (isCancelled()) return false;
            // Shows the checklist again when a launch resumes after review.
            if (!useLaunchProgress.getState().progress) {
              startProgress(backendSteps, modCount);
            }
            // A squad swap still running must finish before the game starts.
            await squadSkins.settle();
            if (isCancelled()) return false;
            // Last, so mods enabled by any step above still win over it.
            await finishSquadsHud?.();
            return startGame(args);
          },
          () => {
            // The review dialog takes over until it launches or is closed.
            clearProgress();
            return reviewCompatibility(profileFolder);
          },
          vanilla,
        );
      } finally {
        unlistenProgress();
      }
      if (!launched) {
        clearProgress();
        logger
          .withMetadata({ vanilla })
          .info("Launch cancelled before the game started");
        attempt.finish("cancelled");
        return;
      }
      squadsHudUnstarted = false;

      const state = usePersistedStore.getState();
      const enabledModCount = vanilla
        ? 0
        : state.localMods.filter(
            (mod) =>
              mod.status === ModStatus.Installed &&
              state.isModEnabledInCurrentProfile(mod.remoteId),
          ).length;
      if (
        attempt.finish("completed", { enabled_mod_count: enabledModCount }) &&
        enabledModCount > 0
      ) {
        captureMilestone("first_modded_launch");
      }
      setLastLaunchVanilla(vanilla);
      advance(null);
      setTimeout(clearProgress, FINISHED_STEPS_MS);
      await queryClient.invalidateQueries({
        queryKey: ["is-game-running"],
      });
      await queryClient.invalidateQueries({ queryKey: MOD_PATHS_KEY });
    } catch (error) {
      clearProgress();
      attempt.finish(
        failureOutcome(isTauriError(error) ? error.kind : undefined),
      );
      if (isTauriError(error) && error.kind === "launchCancelled") {
        logger.info("Launch cancelled while waiting for the game");
        return;
      }
      console.error(error);
      logger.errorOnly(error);
      if (isTauriError(error) && error.kind === "modDataReviewRequired") {
        toast.error(t("errors.modDataReviewRequired"));
        return;
      }
      toast.error(
        getLaunchErrorMessage(
          error,
          t("errors.gameLaunchFailed"),
          t("errors.genericMessage"),
        ),
      );
    } finally {
      if (squadsHudUnstarted) scheduleSquadsHudCleanup();
      stopWatchingCancel();
      resumeAutoReset();
    }
  };

  const launch = async (vanilla = false) => {
    const launchId = beginLaunch();
    if (launchId === null) {
      logger.info("Launch ignored: another launch is in flight");
      return;
    }
    try {
      await runLaunch(vanilla, launchId);
    } finally {
      finishLaunch(launchId);
    }
  };

  return { launch };
};
