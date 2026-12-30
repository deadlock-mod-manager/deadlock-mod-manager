import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  type UseInstallActionReturn,
  useInstallAction,
} from "@/hooks/use-install-action";
import useUninstall from "@/hooks/use-uninstall";
import { changeModsInToast } from "@/lib/mods/change-mods-in-toast";
import { groupModsByHero, type HeroModKind } from "@/lib/mods/hero-mods";
import { nextHeroSelection } from "@/lib/mods/hero-selection";
import { createModToast } from "@/lib/mods/mod-toast";
import { activeSameHeroMods } from "@/lib/mods/same-hero-mods";
import { pickToastId } from "@/lib/squads/wardrobe";
import { usePersistedStore } from "@/lib/store";
import { isGameRunning } from "@/lib/tauri-commands";
import { type LocalMod, ModStatus } from "@/types/mods";

export const useHeroSelection = (): {
  select: (
    hero: string,
    target: LocalMod | null,
    kind: HeroModKind,
  ) => Promise<void>;
  remove: (hero: string, mod: LocalMod) => Promise<void>;
  busyHero: string | null;
  installAction: UseInstallActionReturn;
} => {
  const { t } = useTranslation();
  const { uninstall } = useUninstall();
  const installAction = useInstallAction();
  const hideHeroMod = usePersistedStore((state) => state.hideHeroMod);
  const [busyHero, setBusyHero] = useState<string | null>(null);
  // Two clicks in the same render both read the same `busyHero`, so the state
  // alone cannot keep a second swap out while the first is still running.
  const busyRef = useRef<string | null>(null);

  const beginBusy = useCallback((hero: string) => {
    if (busyRef.current !== null) {
      return false;
    }
    busyRef.current = hero;
    setBusyHero(hero);
    return true;
  }, []);

  const endBusy = useCallback(() => {
    busyRef.current = null;
    setBusyHero(null);
  }, []);

  const change = useCallback(
    (
      hero: string,
      mod: LocalMod,
      active: LocalMod[],
      next: LocalMod[],
      modToast: ReturnType<typeof createModToast>,
    ) =>
      changeModsInToast({
        modToast,
        mod,
        active,
        next,
        uninstall: (entry, options) => uninstall(entry, false, options),
        install: (entry, options) =>
          installAction.performInstall(entry, {
            ...options,
            sameHeroMods: activeSameHeroMods(entry),
          }),
        titles: {
          working: t("skins.changing", { hero }),
          failed: t("skins.swapFailed", { hero }),
        },
        t,
      }),
    [uninstall, installAction, t],
  );

  const select = useCallback(
    async (hero: string, target: LocalMod | null, kind: HeroModKind) => {
      if (!beginBusy(hero)) {
        return;
      }
      try {
        // Read the store fresh, since the rendered props can be stale.
        const activeOfKind = () => {
          const state = usePersistedStore.getState();
          const group = groupModsByHero(state.localMods, {
            includeExtras: state.heroExtrasEnabled,
            hidden: new Set(Object.keys(state.hiddenHeroMods)),
          }).get(hero);
          return {
            skin: group?.activeSkins,
            sound: group?.activeSounds,
            extra: group?.activeExtras,
          }[kind];
        };
        const active = activeOfKind() ?? [];
        const mod = target ?? active[0];
        if (!mod) return;

        const next = nextHeroSelection(active, target);
        const isOn = next.some((entry) => entry.remoteId === mod.remoteId);
        const modToast = createModToast(
          pickToastId(hero),
          mod,
          isOn ? "turnsOn" : "on",
        );
        const result = await change(hero, mod, active, next, modToast);
        if (result !== "applied") return;
        if (kind === "skin") {
          const state = usePersistedStore.getState();
          state.dropOwnSkins(state.activeProfileId, hero);
        }

        const doneTitle = () => {
          if (!target) return t("skins.wearsDefault", { hero });
          // Swapping in the conflict dialog can have taken the others off.
          if (kind === "skin" && isOn && activeOfKind()?.length === 1) {
            return t("skins.nowWears", { hero, mod: mod.name });
          }
          return t(isOn ? "mods.turnedOn" : "mods.turnedOff", {
            mod: mod.name,
          });
        };
        const gameRunning = await isGameRunning().catch(() => false);
        modToast.succeeded(doneTitle(), {
          isOn,
          description: gameRunning ? t("skins.restartHint") : undefined,
        });
      } finally {
        endBusy();
      }
    },
    [beginBusy, endBusy, change, t],
  );

  /**
   * Takes an entry off a hero's list while leaving it in the library. It is
   * switched off on the way out: a hidden entry that stayed installed would
   * leave the hero changed in game with nothing left on the page to undo it.
   */
  const remove = useCallback(
    async (hero: string, mod: LocalMod) => {
      if (!beginBusy(hero)) {
        return;
      }
      try {
        const wasOn = mod.status === ModStatus.Installed;
        const modToast = createModToast(
          pickToastId(hero),
          mod,
          wasOn ? "on" : "off",
        );
        if (wasOn) {
          const result = await change(hero, mod, [mod], [], modToast);
          if (result === "aborted") return;
        }
        hideHeroMod(mod.remoteId);
        modToast.succeeded(
          t("skins.removeFromHeroSuccess", { mod: mod.name }),
          { isOn: false },
        );
      } finally {
        endBusy();
      }
    },
    [beginBusy, endBusy, change, hideHeroMod, t],
  );

  return { select, remove, busyHero, installAction };
};
