import type { TFunction } from "i18next";
import { onDownloadDiscarded } from "@/lib/download/discarded-downloads";
import type { createModToast } from "@/lib/mods/mod-toast";
import { usePersistedStore } from "@/lib/store";
import { findLocalMod } from "@/lib/store/selectors";
import { ModStatus } from "@/types/mods";

interface DownloadToastOptions {
  modToast: ReturnType<typeof createModToast>;
  modId: string;
  title: string;
  t: TFunction;
  /** The download ended without its callbacks. The toast is already closed. */
  onDiscard: () => void;
}

/**
 * Shows a mod's download in the toast of a longer operation. Call `stop` from
 * the download's callbacks, before showing what comes next.
 */
export const showDownloadInToast = ({
  modToast,
  modId,
  title,
  t,
  onDiscard,
}: DownloadToastOptions) => {
  const statusOf = () =>
    findLocalMod(usePersistedStore.getState().localMods, modId)?.status;
  let status = statusOf();
  let progress = 0;

  const show = (description: string) =>
    modToast.working(title, { description, progress, canHide: true });

  const onStatusChange = () => {
    const next = statusOf();
    if (next === status) return;
    const wasPaused = status === ModStatus.Paused;
    status = next;
    if (next === ModStatus.Paused) {
      // It can stay paused for days, and a loading toast can't be closed.
      modToast.dismiss();
    } else if (next === ModStatus.Extracting) {
      progress = 1;
      show(t("mods.installToast.unpacking"));
    } else if (wasPaused && next === ModStatus.Downloading) {
      show(t("mods.installToast.waiting"));
    }
  };

  const unsubscribe = usePersistedStore.subscribe(onStatusChange);
  const stopListening = onDownloadDiscarded(modId, () => {
    stop();
    modToast.dismiss();
    onDiscard();
  });
  const stop = () => {
    unsubscribe();
    stopListening();
  };

  show(t("mods.installToast.waiting"));

  return {
    stop,
    onProgress: (
      share: number,
      description = t("mods.installToast.downloading"),
    ) => {
      progress = share;
      if (status !== ModStatus.Paused) show(description);
    },
  };
};
