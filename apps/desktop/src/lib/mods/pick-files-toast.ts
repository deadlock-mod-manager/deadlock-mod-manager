import type { TFunction } from "i18next";
import {
  notifyDesktop,
  withdrawDesktopNotification,
} from "@/lib/desktop-notifications";
import { createModToast } from "@/lib/mods/mod-toast";
import { usePersistedStore } from "@/lib/store";
import { findLocalMod } from "@/lib/store/selectors";
import { type LocalMod, ModStatus } from "@/types/mods";

/** Stays until the user closes it, or the mod is installed or removed. */
export const showPickFilesToast = (mod: LocalMod, t: TFunction) => {
  const id = `pick-files:${mod.remoteId}`;
  const modToast = createModToast(id, mod, "off");
  const unsubscribe = usePersistedStore.subscribe(({ localMods }) => {
    const current = findLocalMod(localMods, mod.remoteId);
    if (current && current.status !== ModStatus.Installed) return;
    unsubscribe();
    modToast.dismiss();
    withdrawDesktopNotification(id);
  });
  const title = t("reinstall.needsFileSelection", { modName: mod.name });
  const description = t("reinstall.needsFileSelectionBody");
  modToast.notice(title, {
    description,
    duration: Number.POSITIVE_INFINITY,
    onDismiss: unsubscribe,
  });
  notifyDesktop({ key: id, title, body: description });
};
