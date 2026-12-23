import type { TFunction } from "i18next";
import { createModToast } from "@/lib/mods/mod-toast";
import { usePersistedStore } from "@/lib/store";
import { findLocalMod } from "@/lib/store/selectors";
import { type LocalMod, ModStatus } from "@/types/mods";

/** Stays until the user closes it, or the mod is installed or removed. */
export const showPickFilesToast = (mod: LocalMod, t: TFunction) => {
  const modToast = createModToast(`pick-files:${mod.remoteId}`, mod, "off");
  const unsubscribe = usePersistedStore.subscribe(({ localMods }) => {
    const current = findLocalMod(localMods, mod.remoteId);
    if (current && current.status !== ModStatus.Installed) return;
    unsubscribe();
    modToast.dismiss();
  });
  modToast.notice(t("reinstall.needsFileSelection", { modName: mod.name }), {
    description: t("reinstall.needsFileSelectionBody"),
    duration: Number.POSITIVE_INFINITY,
    onDismiss: unsubscribe,
  });
};
