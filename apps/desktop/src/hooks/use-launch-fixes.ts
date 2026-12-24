import { toast } from "@deadlock-mods/ui/components/sonner";
import { useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import {
  useCompatibilityReview,
  useLaunchFixPrompt,
} from "@/components/providers/compatibility-review";
import { fixMods } from "@/hooks/use-mod-health";
import { getErrorMessage } from "@/lib/errors";
import logger from "@/lib/logger";
import {
  heldBackPromptKey,
  heldBackToAsk,
  launchFixDecision,
} from "@/lib/mods/mod-health";
import {
  invalidateModHealth,
  modHealthQueryKey,
} from "@/lib/mods/mod-health-queries";
import { usePersistedStore } from "@/lib/store";
import type { ModHealth } from "@/types/generated/ModHealth";
import type { ModHealthReport } from "@/types/generated/ModHealthReport";
import { ModStatus } from "@/types/mods";

const ASKED_STORAGE_KEY = "mod-health.asked-held-back";

const askedSchema = z.array(z.string());

const askedHeldBack = (): Set<string> => {
  try {
    return new Set(
      askedSchema.parse(
        JSON.parse(window.localStorage.getItem(ASKED_STORAGE_KEY) ?? "[]"),
      ),
    );
  } catch {
    return new Set();
  }
};

const rememberHeldBack = (mods: readonly ModHealth[]) => {
  const asked = askedHeldBack();
  for (const health of mods) asked.add(heldBackPromptKey(health));
  window.localStorage.setItem(ASKED_STORAGE_KEY, JSON.stringify([...asked]));
};

const savedFixChoices = async (
  profileFolder: string | null,
): Promise<Record<string, boolean>> => {
  try {
    return await invoke<Record<string, boolean>>(
      "get_mod_compatibility_settings",
      { profileFolder },
    );
  } catch (error) {
    logger.withError(error).warn("Could not read which mods are fixed");
    return {};
  }
};

type LaunchFixSteps = {
  beforeDialog: () => void;
  beforeFix: () => void;
  isCancelled: () => boolean;
};

/**
 * Fixes enabled mods made for an older game version before a modded launch.
 * It asks first, except about mods the player already chose to fix or when
 * automatic fixes are on. Other mods that automatic fixes skip are asked about
 * once per game build and finding set. Resolves false when the player backs
 * out, so the launch stops.
 */
export const useLaunchFixes = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const review = useCompatibilityReview();
  const askLaunchFix = useLaunchFixPrompt();

  return async (
    profileFolder: string | null,
    { beforeDialog, beforeFix, isCancelled }: LaunchFixSteps,
  ): Promise<boolean> => {
    const state = usePersistedStore.getState();
    const cachedReport = queryClient.getQueryData<ModHealthReport>(
      modHealthQueryKey(profileFolder),
    );
    const report =
      cachedReport ??
      (state.gamePath
        ? await queryClient
            .ensureQueryData({
              queryKey: modHealthQueryKey(profileFolder),
              queryFn: () =>
                invoke<ModHealthReport>("get_mod_health", { profileFolder }),
              staleTime: 30_000,
            })
            .catch(() => undefined)
        : undefined);
    const isEnabled = (modId: string) =>
      state.localMods.some(
        (mod) => mod.remoteId === modId && mod.status === ModStatus.Installed,
      ) && state.isModEnabledInCurrentProfile(modId);
    const choices = await savedFixChoices(profileFolder);
    if (isCancelled()) return false;
    const isChosen = (modId: string) => choices[modId] === true;
    const decision = launchFixDecision({
      report,
      isEnabled,
      isChosen,
      autoFixMods: state.autoFixMods,
    });
    const heldBack = heldBackToAsk({
      report,
      isEnabled,
      isChosen,
      asked: askedHeldBack(),
    });
    let modIds = decision.fix;

    if (decision.ask.length > 0) {
      beforeDialog();
      const choice = await askLaunchFix({
        kind: "autoFixOff",
        count: decision.ask.length,
      });
      if (choice === "cancel") return false;
      if (choice === "fix") modIds = [...modIds, ...decision.ask];
    }

    let pendingRememberHeldBack: readonly ModHealth[] = [];
    if (heldBack.length > 0) {
      beforeDialog();
      const choice = await askLaunchFix({
        kind: "heldBack",
        mods: heldBack.map((health) => ({
          name:
            state.localMods.find((mod) => mod.remoteId === health.modId)
              ?.name ?? health.modId,
          health,
        })),
      });
      if (choice === "cancel") return false;
      if (choice === "fix") {
        modIds = [...modIds, ...heldBack.map((health) => health.modId)];
        pendingRememberHeldBack = heldBack;
      } else {
        rememberHeldBack(heldBack);
      }
    }
    if (modIds.length === 0) return true;

    beforeFix();
    try {
      const outcome = await fixMods(profileFolder, modIds, async (folder) => {
        if (isCancelled()) return false;
        beforeDialog();
        return review(folder, { launchAfterApply: true });
      });
      if (outcome !== "cancelled" && pendingRememberHeldBack.length > 0) {
        rememberHeldBack(pendingRememberHeldBack);
      }
      return outcome !== "cancelled";
    } catch (error) {
      // The mods still load with their original files, so a failed fix
      // should not cost the player their launch.
      logger.withError(error).error("Could not fix mods before launch");
      toast.error(t("modHealth.fixFailed"), {
        description: getErrorMessage(error),
      });
      return true;
    } finally {
      await invalidateModHealth(queryClient);
    }
  };
};
