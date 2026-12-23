import { RuntimeError } from "@deadlock-mods/common/client-errors";
import type { ServerBrowserEntry } from "@deadlock-mods/shared";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useConfirm } from "@/components/providers/alert-dialog";
import {
  type JoinOutcome,
  joinServer,
} from "@/components/server-browser/server-join/join-action";
import type { ResolvedRequirementStatus } from "@/hooks/use-server-join";
import type { useServerStage } from "@/hooks/use-server-stage";
import { getErrorMessage } from "@/lib/errors";
import { restoreProfileGameinfo } from "@/lib/gameinfo";
import { pauseGameinfoAutoReset } from "@/lib/gameinfo-auto-reset";
import { useLaunchProgress } from "@/lib/launch-progress";
import logger from "@/lib/logger";
import {
  isJoinWatched,
  showConnectStep,
  showJoinHandedOff,
  showPasswordStep,
  startJoinToast,
} from "@/lib/server-join-toast";
import { usePersistedStore } from "@/lib/store";
import { isGameRunning } from "@/lib/tauri-commands";
import { getAdditionalArgs } from "@/lib/launch-options";
import { useSquadsLaunch } from "@/lib/squads/use-squads-launch";

const GAME_EXIT_POLL_MS = 500;
const GAME_EXIT_TIMEOUT_MS = 20_000;

/** The user declined the restart the join needed, so nothing happened. */
type JoinResult = JoinOutcome | { kind: "cancelled" };

interface JoinVariables {
  server: ServerBrowserEntry;
  password: string;
  keepActiveProfile: boolean;
  requirements: ResolvedRequirementStatus[];
  /** Server content or required mods have to be staged before launching. */
  needsMods: boolean;
}

interface JoinServerOptions {
  /** True while the caller shows the join's error itself, or nobody needs it. */
  hidesErrorToast: () => boolean;
}

const waitForGameExit = async (): Promise<boolean> => {
  const deadline = Date.now() + GAME_EXIT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (!(await isGameRunning())) return true;
    await new Promise((resolve) => setTimeout(resolve, GAME_EXIT_POLL_MS));
  }
  return false;
};

/**
 * Runs the whole join: restore or stage gameinfo.gi, restart the game if that
 * changed anything, then hand off to `joinServer`.
 */
export const useJoinServer = (
  stager: ReturnType<typeof useServerStage>,
  { hidesErrorToast }: JoinServerOptions,
) => {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const getActiveProfile = usePersistedStore((s) => s.getActiveProfile);
  const clearLastJoin = usePersistedStore((s) => s.clearLastJoin);
  const consoleLog = usePersistedStore((s) => s.gamePresenceEnabled);
  const squadsLaunch = useSquadsLaunch();
  const [closingGame, setClosingGame] = useState(false);

  /** gameinfo.gi is only read at startup, so our changes need a restart. */
  const ensureGameClosed = async (): Promise<boolean> => {
    const shouldRestart = await confirm({
      title: t("servers.join.gameRunning.title"),
      body: t("servers.join.gameRunning.body"),
      actionButton: t("servers.join.gameRunning.restart"),
      cancelButton: t("common.cancel"),
      actionButtonVariant: "default",
    });
    if (!shouldRestart) return false;

    setClosingGame(true);
    try {
      await invoke("stop_game").catch((error) => {
        logger.withError(error).warn("Failed to stop the game before joining");
      });
      if (await waitForGameExit()) return true;
    } finally {
      setClosingGame(false);
    }
    throw new RuntimeError(t("servers.join.gameStillRunning"));
  };

  const reportOutcome = (
    outcome: JoinResult,
    { server, password }: JoinVariables,
  ): void => {
    switch (outcome.kind) {
      case "cancelled":
        return;
      case "gateway":
        toast.info(t("servers.detail.openExternal"));
        return;
      case "launched":
        if (outcome.passwordSkipped) showPasswordStep(t);
        else if (!outcome.watched) showJoinHandedOff(t);
        return;
      case "steam-url":
        if (!isJoinWatched()) showJoinHandedOff(t);
        return;
      case "manual":
        showConnectStep(
          {
            address: outcome.code,
            password: server.password_protected ? password : undefined,
          },
          t,
        );
        return;
      case "no-connect-method":
        toast.error(t("servers.join.noConnectMethod"));
        return;
      default: {
        const exhaustive: never = outcome;
        logger
          .withMetadata({ outcome: exhaustive })
          .warn("Unhandled join outcome");
      }
    }
  };

  const mutation = useMutation({
    meta: { skipGlobalErrorHandler: true },
    // A restart here is ours, so it must not trigger the vanilla auto-reset.
    onMutate: () => pauseGameinfoAutoReset(),
    mutationFn: async ({
      server,
      password,
      keepActiveProfile,
      requirements,
      needsMods,
    }: JoinVariables): Promise<JoinResult> => {
      const additionalArgs = await getAdditionalArgs();

      // The gateway path just opens a URL; nothing touches the game install.
      if (server.gateway_url) {
        return await joinServer({
          server,
          password,
          additionalArgs,
          gameRunning: false,
          consoleLog,
        });
      }

      if (useLaunchProgress.getState().inFlight !== null) {
        logger.info("Join ignored: another launch is in flight");
        return { kind: "cancelled" };
      }

      // Staging always rewrites gameinfo.gi. Without mods we only need a
      // restart if a previous join actually left something behind.
      let needsRestart = needsMods;
      if (!needsMods) {
        const restored = await restoreProfileGameinfo(
          getActiveProfile()?.folderName ?? null,
        );
        if (restored) {
          clearLastJoin();
          needsRestart = true;
        }
      }

      let gameRunning = await isGameRunning();
      if (needsRestart && gameRunning) {
        if (!(await ensureGameClosed())) return { kind: "cancelled" };
        gameRunning = false;
      }

      if (needsMods) {
        await stager.stage(server, {
          layered: keepActiveProfile,
          requirements,
        });
      }
      // This launch skips launch preparation, where the icon HUD is checked.
      if (!gameRunning) {
        await squadsLaunch.keepStaleHudOut(
          getActiveProfile()?.folderName ?? null,
        );
      }

      startJoinToast(server.name);
      return await joinServer({
        server,
        password,
        additionalArgs,
        gameRunning,
        consoleLog,
      });
    },
    onSuccess: reportOutcome,
    onError: (error, { server }) => {
      logger.withError(error).error("Server join failed");
      if (hidesErrorToast()) return;
      toast.error(t("servers.join.failed", { name: server.name }), {
        description: getErrorMessage(error),
      });
    },
    onSettled: (_data, _error, _variables, resumeAutoReset) => {
      resumeAutoReset?.();
      queryClient.invalidateQueries({ queryKey: ["is-game-running"] });
    },
  });

  return { join: mutation, closingGame };
};
