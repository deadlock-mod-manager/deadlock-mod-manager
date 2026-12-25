import { toast } from "@deadlock-mods/ui/components/sonner";
import type { TFunction } from "i18next";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useUnattendedModSwap } from "@/hooks/use-unattended-mod-swap";
import { launchHoldsReception, useLaunchProgress } from "@/lib/launch-progress";
import { createModToast } from "@/lib/mods/mod-toast";
import {
  heroesToRestore,
  heroGroupsOf,
  restoreOwnSkins,
} from "@/lib/mods/own-skins";
import type { OwnSkinsResult } from "@/lib/mods/own-skins.types";
import { useOwnSkinsProgress } from "@/lib/mods/own-skins-progress";
import { readSwapProfile } from "@/lib/mods/read-swap-profile";
import { syncInstalledVpksFromManifest } from "@/lib/mods/sync-installed-vpks";
import { betweenReceptions, changingFiles } from "@/lib/squads/reception";
import { pickToastId } from "@/lib/squads/wardrobe";
import { usePersistedStore } from "@/lib/store";
import { isGameRunning } from "@/lib/tauri-commands";

/** The toast a skin swap on the hero's page shows, or null with nothing to show. */
const restoreToast = (hero: string, t: TFunction) => {
  const state = usePersistedStore.getState();
  const saved = state.ownSkins[state.activeProfileId]?.[hero] ?? [];
  const group = heroGroupsOf(state).get(hero);
  const own = group?.skins.filter((mod) => saved.includes(mod.remoteId)) ?? [];
  const mod = own[0] ?? group?.activeSkins[0];
  if (!mod) return null;
  const modToast = createModToast(
    pickToastId(hero),
    mod,
    own.length > 0 ? "turnsOn" : "on",
  );
  return {
    working: () => modToast.working(t("skins.changing", { hero })),
    finish: (result: OwnSkinsResult | undefined) => {
      if (result === "failed") {
        modToast.failed(t("skins.swapFailed", { hero }));
      } else if (result !== "restored") {
        modToast.dismiss();
      } else if (own.length > 0) {
        modToast.succeeded(
          t("skins.nowWears", {
            hero,
            mod: own.map(({ name }) => name).join(", "),
          }),
        );
      } else {
        modToast.succeeded(t("skins.wearsDefault", { hero }), { isOn: false });
      }
    },
  };
};

/** The game or a launch can start at any moment, and then nothing may change. */
const mayRestoreNow = async () =>
  !(await isGameRunning().catch(() => true)) &&
  !launchHoldsReception(useLaunchProgress.getState());

/**
 * Puts the user's own skins back on every hero Shuffle no longer rolls. Heroes
 * it doesn't get to, because the game or a launch started, get theirs at the
 * next modded launch.
 */
export const useRestoreOwnSkins = () => {
  const { t } = useTranslation();
  const swap = useUnattendedModSwap({ refuseIfGameRunning: true });

  return useCallback(async () => {
    if (useOwnSkinsProgress.getState().progress) return;
    const heroes = heroesToRestore(usePersistedStore.getState());
    if (heroes.length === 0) return;
    const report = (done: number) =>
      useOwnSkinsProgress.setState({
        progress: { done, total: heroes.length },
      });
    report(0);
    const [only] = heroes.length === 1 ? heroes : [];
    const heroToast = only === undefined ? null : restoreToast(only, t);
    const results: OwnSkinsResult[] = [];
    try {
      if (!(await mayRestoreNow())) return;
      heroToast?.working();
      const profile = await readSwapProfile();
      for (const hero of heroes) {
        await betweenReceptions(async () => {
          if (!(await mayRestoreNow())) {
            results.push("stopped");
            return;
          }
          await changingFiles(async () => {
            results.push(await restoreOwnSkins(swap, profile, hero));
          });
        });
        if (results.at(-1) === "stopped") break;
        report(results.length);
      }
      await syncInstalledVpksFromManifest(profile.folder, profile.id);
      const failed = results.filter((result) => result === "failed").length;
      if (!heroToast && failed > 0) {
        toast.warning(t("skins.shuffle.restoreFailed", { count: failed }));
      }
    } finally {
      heroToast?.finish(results[0]);
      useOwnSkinsProgress.setState({ progress: null });
    }
  }, [swap, t]);
};
