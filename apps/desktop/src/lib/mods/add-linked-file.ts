import type { TFunction } from "i18next";
import {
  applyArchiveSelection,
  type ModOptionsProgress,
  saveArchiveSelection,
} from "@/hooks/use-mod-options";
import { getErrorMessage } from "@/lib/errors";
import { isGameRunningError } from "@/lib/game-guard";
import { createLogger } from "@/lib/logger";
import type { createModToast } from "@/lib/mods/mod-toast";
import { deriveActiveArchiveNames } from "@/lib/mods/mod-variants";
import { usePersistedStore } from "@/lib/store";
import type { toastRetryAction } from "@/lib/toast-retry-action";
import { formatSize } from "@/lib/utils";
import type { LocalMod, ModDownloadItem } from "@/types/mods";

const logger = createLogger("add-linked-file");

interface AddLinkedFileOptions {
  mod: LocalMod;
  file: ModDownloadItem;
  /** Every archive the mod offers, in the author's order. */
  archiveNames: string[];
  modToast: ReturnType<typeof createModToast>;
  retryAction: ReturnType<typeof toastRetryAction>;
  t: TFunction;
}

const describe = (progress: ModOptionsProgress, t: TFunction) => {
  switch (progress.phase) {
    case "downloading":
      return progress.total
        ? {
            description: t("mods.installToast.downloadingBytes", {
              done: formatSize(progress.downloaded),
              total: formatSize(progress.total),
            }),
            progress: progress.downloaded / progress.total,
          }
        : { description: t("mods.installToast.downloading") };
    case "extracting":
      return { description: t("mods.installToast.unpacking"), progress: 1 };
    case "copying":
    case "applying":
      return { description: t("mods.installToast.applying"), progress: 1 };
  }
};

/** Adds another file to an installed mod, as Manage files would, in its toast. */
export const addLinkedFile = async ({
  mod,
  file,
  archiveNames,
  modToast,
  retryAction,
  t,
}: AddLinkedFileOptions): Promise<void> => {
  const names = { file: file.name, name: mod.name };
  const title = t("mods.installToast.addingFile", names);
  const selection = {
    selectedArchives: [file],
    deselectedArchives: [],
    allCheckedArchiveNames: [...deriveActiveArchiveNames(mod), file.name],
  };

  modToast.working(title);
  try {
    const applied = await applyArchiveSelection(mod, selection, {
      profileFolder:
        usePersistedStore.getState().getActiveProfile()?.folderName ?? null,
      archiveNames,
      setProgress: (progress) => modToast.working(title, describe(progress, t)),
      t,
    });
    saveArchiveSelection(mod, applied, selection, archiveNames);
    modToast.succeeded(t("mods.deepLinkFileAdded", names));
  } catch (error) {
    if (isGameRunningError(error)) {
      modToast.notice(t("mods.installToast.fileNotAdded", names));
      return;
    }
    logger
      .withMetadata({ remoteId: mod.remoteId, file: file.name })
      .withError(error)
      .error("Failed to add linked file to installed mod");
    modToast.failed(t("mods.installToast.addFileFailed", names), {
      description: getErrorMessage(error),
      action: retryAction,
    });
  }
};
