import { NotFoundError } from "@deadlock-mods/common/client-errors";
import { toast } from "@deadlock-mods/ui/components/sonner";
import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import LIVE_BRIDGE_LOGO from "@/assets/live-bridge.svg?raw";
import { useInstallAction } from "@/hooks/use-install-action";
import { useModProcessor } from "@/hooks/use-mod-processor";
import { isLiveBridge, LIVE_BRIDGE_LINK, ModCategory } from "@/lib/constants";
import { getErrorMessage } from "@/lib/errors";
import logger from "@/lib/logger";
import { createModToast } from "@/lib/mods/mod-toast";
import { PROCESSING_TOAST_ID } from "@/lib/processing-toast-id";
import { usePersistedStore } from "@/lib/store";
import type { BridgeStatus } from "@/types/generated/BridgeStatus";
import { type LocalMod, ModStatus } from "@/types/mods";

export const LIVE_BRIDGE_NAME = "Live Scoreboard Bridge";
export const LIVE_BRIDGE_AUTHOR = "Okaza";

// Shared by every caller, so the renderer's automatic update and the notice's
// button see one update in flight rather than starting a second.
const UPDATE_KEY = ["live-bridge-update"];
const UPDATE_TOAST_ID = "live-bridge-update";
// Checking opens every addon's directory tree, so it is not repeated on every
// focus or mount.
const STATUS_STALE_MS = 5 * 60 * 1000;

const bridgeIn = (mods: LocalMod[]) => mods.find(isLiveBridge);

const findBridge = () => bridgeIn(usePersistedStore.getState().localMods);

/**
 * The live bridge HUD mod that feeds the Live tab: whether it is in the
 * library, whether the game will load it, and installing or enabling it. The
 * backend builds it from the installed game, so it matches the current patch.
 */
export const useLiveBridge = () => {
  const { t } = useTranslation();
  const { processMod } = useModProcessor();
  const { performInstall } = useInstallAction();
  const queryClient = useQueryClient();
  const inLibrary = usePersistedStore((state) => !!bridgeIn(state.localMods));
  // The enabled bridge's file in the addons folder, as the library recorded
  // it. Enabling, disabling or deleting the bridge changes this, which re-runs
  // the cached check below.
  const installedVpk = usePersistedStore((state) => {
    const bridge = bridgeIn(state.localMods);
    return bridge?.status === ModStatus.Installed
      ? (bridge.installedVpks?.[0] ?? null)
      : null;
  });
  const profileFolder = usePersistedStore(
    (state) => state.getActiveProfile()?.folderName ?? null,
  );
  // Outdated means built from an older game or bridge.
  const status = useQuery({
    queryKey: ["live-bridge-status", profileFolder, installedVpk],
    queryFn: () =>
      invoke<BridgeStatus>("live_bridge_status", {
        profileFolder,
        installedVpk,
      }),
    staleTime: STATUS_STALE_MS,
    meta: { skipGlobalErrorHandler: true },
  });
  const refreshEnabled = () =>
    queryClient.invalidateQueries({ queryKey: ["live-bridge-status"] });

  // Adding a local mod only puts it in the library; enabling is the same step
  // My Mods runs, which copies it into the active profile. Its toast continues
  // the one that followed the build.
  const enableInLibrary = async () => {
    const bridge = findBridge();
    if (!bridge) {
      throw new NotFoundError("The live bridge is not in the library");
    }
    const bridgeToast = createModToast(PROCESSING_TOAST_ID, bridge);
    bridgeToast.working(t("stats.live.bridge.turningOn"));
    let settled = false;
    await performInstall(bridge, {
      onOutcome: (outcome) => {
        settled = true;
        if (outcome.kind === "done") {
          bridgeToast.succeeded(t("stats.live.bridge.turnedOn"), {
            description: t("stats.live.bridge.restartHint"),
          });
        } else if (outcome.kind === "failed") {
          bridgeToast.failed(t("stats.live.bridge.installFailed"), {
            description: outcome.reason,
          });
        } else {
          bridgeToast.dismiss();
        }
      },
    });
    if (!settled) bridgeToast.dismiss();
  };

  const install = useMutation({
    meta: { skipGlobalErrorHandler: true },
    mutationFn: async () => {
      if (!findBridge()) {
        const added = await processMod(
          {
            name: LIVE_BRIDGE_NAME,
            author: LIVE_BRIDGE_AUTHOR,
            link: LIVE_BRIDGE_LINK,
            description: t("stats.live.bridge.modDescription"),
            imageFile: new File([LIVE_BRIDGE_LOGO], "live-bridge.svg", {
              type: "image/svg+xml",
            }),
          },
          ModCategory.HUD,
          { kind: "liveBridge" },
          { announce: false },
        );
        // The processor already said why.
        if (added === null) return;
      }
      await enableInLibrary();
    },
    onSettled: refreshEnabled,
    onError: (error) => {
      logger.withError(error).error("Failed to install the live bridge");
      toast.error(t("stats.live.bridge.installFailed"), {
        id: PROCESSING_TOAST_ID,
        description: getErrorMessage(error),
      });
    },
  });

  // Rebuilt into the library's copy, which then replaces the enabled one.
  const update = useMutation({
    mutationKey: UPDATE_KEY,
    meta: { skipGlobalErrorHandler: true },
    mutationFn: async () => {
      const bridge = findBridge();
      if (!bridge || !installedVpk) {
        throw new NotFoundError("The live bridge is not enabled");
      }
      const bridgeToast = createModToast(UPDATE_TOAST_ID, bridge, "on");
      bridgeToast.working(t("stats.live.bridge.updatingBridge"));
      await invoke("update_live_bridge", {
        modId: bridge.id,
        profileFolder,
        installedVpk,
      });
      bridgeToast.succeeded(t("stats.live.bridge.updated"));
    },
    onSettled: refreshEnabled,
    onError: (error) => {
      logger.withError(error).error("Failed to update the live bridge");
      const title = t("stats.live.bridge.updateFailed");
      const description = t("stats.live.bridge.updateFailedHint");
      const bridge = findBridge();
      if (bridge) {
        createModToast(UPDATE_TOAST_ID, bridge, "on").failed(title, {
          description,
        });
      } else {
        toast.error(title, { id: UPDATE_TOAST_ID, description });
      }
    },
  });

  return {
    inLibrary,
    // `null` until the bridge has been checked, so prompts never flash.
    status: status.data ?? null,
    isUpdating: useIsMutating({ mutationKey: UPDATE_KEY }) > 0,
    install,
    update,
  };
};
