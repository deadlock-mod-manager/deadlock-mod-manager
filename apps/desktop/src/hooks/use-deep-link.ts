import { toast } from "@deadlock-mods/ui/components/sonner";
import { useQueryClient } from "@tanstack/react-query";
import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { modDownloadsQueryOptions } from "@/hooks/use-mod-downloads";
import { useLinkedModInstall } from "@/hooks/use-linked-mod-install";
import { addLinkedFile } from "@/lib/mods/add-linked-file";
import type { ModEntryPoint } from "@/lib/analytics/schema";
import { getMod } from "@/lib/api-client";
import { getErrorMessage } from "@/lib/errors";
import logger from "@/lib/logger";
import { fileIdFromDownloadUrl } from "@/lib/mod-interchange";
import { createModToast } from "@/lib/mods/mod-toast";
import { deriveActiveArchiveNames } from "@/lib/mods/mod-variants";
import { serializeSubmissionRef } from "@/lib/mods/submission-ref";
import {
  finishOneClickInstall,
  oneClickToastId,
  startOneClickInstall,
  takeStartupDeepLink,
} from "@/lib/one-click-installs";
import { usePersistedStore } from "@/lib/store";
import { findLocalMod } from "@/lib/store/selectors";
import { toastRetryAction } from "@/lib/toast-retry-action";
import { ModStatus } from "@/types/mods";

export type DeepLinkData = {
  download_url: string;
  mod_type: string;
  mod_id: string;
};

const GAMEBANANA_MMDL_REGEX =
  /^https:\/\/(?:[^/]+\.)?gamebanana\.com\/mmdl\/(\d+)(?:[/?#]|$)/i;

export type OneClickInstall = (
  link: DeepLinkData,
  entryPoint: ModEntryPoint,
  onAccepted?: (slug: string) => void,
) => Promise<void>;

/**
 * Downloads and installs a GameBanana 1-click link into the active profile.
 * Mount once: the returned function is stable and de-duplicates by mod.
 */
export const useOneClickInstall = (): OneClickInstall => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const downloadAndInstall = useLinkedModInstall();

  const handle: OneClickInstall = async (link, entryPoint, onAccepted) => {
    const { download_url, mod_id, mod_type } = link;
    const submissionType = mod_type.toLowerCase();
    const slug =
      submissionType === "mod" || submissionType === "sound"
        ? serializeSubmissionRef({
            provider: "gamebanana",
            submissionType,
            submissionId: mod_id,
          })
        : null;
    const fileId = download_url.match(GAMEBANANA_MMDL_REGEX)?.[1];

    if (!slug || !fileId) {
      logger.warn("Rejected invalid deep-link payload");
      toast.error(t("mods.invalidDeepLink"));
      return;
    }

    // Prevent duplicate processing of the same mod
    if (!startOneClickInstall(slug, entryPoint)) {
      logger
        .withMetadata({ remoteId: slug })
        .warn("Already processing deep link for mod");
      return;
    }

    logger.withMetadata({ remoteId: slug, fileId }).info("Deep link received");

    const toastId = oneClickToastId(slug);
    const retryAction = toastRetryAction(
      t("mods.installToast.retry"),
      () => void handleRef.current(link, entryPoint),
    );
    let failLink = (description: string) => {
      toast.error(t("mods.installToast.linkFailed"), {
        id: toastId,
        description,
        action: retryAction,
      });
    };

    toast.loading(t("mods.deepLinkPreparing"), { id: toastId });
    try {
      onAccepted?.(slug);

      const modData = await getMod(slug);
      const { name, remoteId } = modData;
      failLink = (description) =>
        createModToast(toastId, modData).failed(
          t("mods.installToast.failed", { name }),
          { description, action: retryAction },
        );

      // Record the file as the download dialog would, under the name the
      // mod's file list and Manage files know it by.
      const { downloads } = await queryClient.fetchQuery({
        ...modDownloadsQueryOptions(remoteId),
        staleTime: 0,
        // Offline, a paused request would leave the toast loading.
        networkMode: "always",
      });
      const requested = downloads.find(
        (download) => fileIdFromDownloadUrl(download.url) === Number(fileId),
      );

      const existingMod = findLocalMod(
        usePersistedStore.getState().localMods,
        remoteId,
      );
      const installedMod =
        existingMod?.status === ModStatus.Installed ? existingMod : undefined;
      const modToast = createModToast(
        toastId,
        modData,
        installedMod ? "on" : "turnsOn",
      );

      if (!requested) {
        logger
          .withMetadata({ remoteId, fileId })
          .warn("The linked file is not offered by this mod");
        finishOneClickInstall(slug);
        modToast.failed(t("mods.installToast.failed", { name }), {
          description: t("mods.installToast.linkedFileMissing"),
        });
        return;
      }

      if (!installedMod) {
        downloadAndInstall({
          slug,
          mod: modData,
          selectedFiles: [requested],
          allFiles: downloads,
          entryPoint,
          keepArchiveNames: true,
        });
        return;
      }

      if (deriveActiveArchiveNames(installedMod).has(requested.name)) {
        logger
          .withMetadata({ remoteId })
          .info("Mod already installed, skipping download and installation");
        finishOneClickInstall(slug);
        modToast.notice(t("mods.deepLinkAlreadyInstalled", { name }));
        return;
      }

      try {
        await addLinkedFile({
          mod: installedMod,
          file: requested,
          archiveNames: downloads.map((download) => download.name),
          modToast,
          retryAction,
          t,
        });
      } finally {
        finishOneClickInstall(slug);
      }
    } catch (error) {
      logger.withError(error).error("Failed to process deep link");
      finishOneClickInstall(slug);
      failLink(getErrorMessage(error));
    }
  };

  const handleRef = useRef(handle);
  handleRef.current = handle;

  return useCallback<OneClickInstall>(
    (link, entryPoint, onAccepted) =>
      handleRef.current(link, entryPoint, onAccepted),
    [],
  );
};

export const useDeepLink = (installFromLink: OneClickInstall) => {
  // useNavigate changes identity on every route change; reading it through a
  // ref keeps the listener registered once.
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  useEffect(() => {
    let unlisten: (() => void) | undefined;

    const setupDeepLinkListener = async () => {
      try {
        logger.debug("Setting up deep link listener");

        // A clicked link shows its mod, unlike background Remote Installs.
        const install = (link: DeepLinkData) =>
          installFromLink(link, "deep_link", (slug) =>
            navigateRef.current(`/mods/${slug}`),
          );
        unlisten = await listen<DeepLinkData>("deep-link-received", (event) =>
          install(event.payload),
        );

        const startupLink = await takeStartupDeepLink();
        if (startupLink) {
          void install(startupLink);
        }
      } catch (error) {
        logger.withError(error).error("Failed to setup deep link listener");
      }
    };

    setupDeepLinkListener();

    // Cleanup function
    return () => {
      if (unlisten) {
        unlisten();
      }
    };
  }, [installFromLink]);
};
