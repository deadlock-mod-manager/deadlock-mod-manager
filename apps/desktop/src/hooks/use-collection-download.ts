import type { ModDto } from "@deadlock-mods/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { queueModDownload } from "@/hooks/use-download";
import { modDownloadsQueryOptions } from "@/hooks/use-mod-downloads";
import { downloadsToast } from "@/lib/download/downloads-toast";
import { downloadManager } from "@/lib/download/manager";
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

      const endPreparing = downloadsToast.prepare();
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
            if (downloadManager.isQueued(mod.remoteId)) continue;
            const download = downloadsToast.follow(mod);
            queueModDownload(mod, [file], {
              allFiles: downloads,
              profileFolder,
              analyticsEntryPoint: "collection",
              onComplete: download.downloaded,
              onCancel: download.cancelled,
              onError: (error) => download.failed(error.message),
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
        } finally {
          setPrepared((count) => count + 1);
        }
      }
      summary.finish();
      endPreparing();
    },
    meta: { skipGlobalErrorHandler: true },
  });

  return { ...mutation, prepared };
};
