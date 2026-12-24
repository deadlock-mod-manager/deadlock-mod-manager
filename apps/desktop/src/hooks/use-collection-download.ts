import type { ModDto } from "@deadlock-mods/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { queueModDownload } from "@/hooks/use-download";
import { modDownloadsQueryOptions } from "@/hooks/use-mod-downloads";
import { notifyDesktop } from "@/lib/desktop-notifications";
import {
  DownloadAlreadyQueuedError,
  DownloadCancelledError,
} from "@/lib/download/queue";
import logger from "@/lib/logger";
import { createCollectionDownloadToast } from "@/lib/mods/collection-download-toast";
import { usePersistedStore } from "@/lib/store";

export const useCollectionDownload = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toastId = useId();
  const [prepared, setPrepared] = useState(0);

  const mutation = useMutation({
    // Offline, a paused request would leave the toast loading.
    networkMode: "always",
    mutationFn: async (mods: ModDto[]) => {
      const profileFolder =
        usePersistedStore.getState().getActiveProfile()?.folderName ?? null;
      const summary = createCollectionDownloadToast(toastId, mods, t);

      setPrepared(0);
      // Sequential: file lists share GameBanana's rate budget with the
      // catalog, and the downloads queue up one after another anyway.
      for (const [index, mod] of mods.entries()) {
        summary.preparing(index);
        try {
          const { downloads } = await queryClient.fetchQuery({
            ...modDownloadsQueryOptions(mod.remoteId),
            networkMode: "always",
          });
          // Picking a variant for the user could install the wrong one.
          const file = downloads.length === 1 ? downloads[0] : undefined;
          if (file) {
            queueModDownload(mod, [file], {
              allFiles: downloads,
              profileFolder,
              analyticsEntryPoint: "collection",
              onComplete: () =>
                notifyDesktop({
                  title: t("downloads.downloadComplete", { name: mod.name }),
                  afterDownloads: true,
                }),
              onError: (error) => {
                // Mods that failed earlier stay pending until their turn.
                if (
                  error instanceof DownloadAlreadyQueuedError ||
                  error instanceof DownloadCancelledError
                ) {
                  return;
                }
                summary.downloadFailed(mod, error.message);
                notifyDesktop({
                  title: t("downloads.downloadFailed", { name: mod.name }),
                  body: error.message,
                  failed: true,
                  afterDownloads: true,
                });
              },
            });
            summary.queued();
          } else {
            summary.needsFileChoice(mod);
          }
        } catch (error) {
          logger
            .withMetadata({ mod: mod.remoteId })
            .withError(error)
            .warn("Failed to load collection mod files");
          summary.unavailable(mod);
        }
        setPrepared((count) => count + 1);
      }
      summary.finish();
    },
    meta: { skipGlobalErrorHandler: true },
  });

  return { ...mutation, prepared };
};
