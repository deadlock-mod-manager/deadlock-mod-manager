import { ProviderError } from "@deadlock-mods/common/client-errors";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { MultiFileDownloadDialog } from "@/components/downloads/multi-file-download-dialog";
import { useConfirm } from "@/components/providers/alert-dialog";
import { AddModSourceDialog } from "@/components/settings/add-mod-source-dialog";
import { useLinkedModInstall } from "@/hooks/use-linked-mod-install";
import type { ModEntryPoint } from "@/lib/analytics/schema";
import { getErrorMessage } from "@/lib/errors";
import logger from "@/lib/logger";
import {
  listNativeSources,
  NATIVE_SOURCES_QUERY_KEY,
  nativeModDownloads,
  resolveNativeSourceLink,
  setNativeSourceEnabled,
  toNativeModDto,
} from "@/lib/mod-sources";
import { createModToast } from "@/lib/mods/mod-toast";
import {
  linkedComponentIds,
  nativeComponentDownloads,
} from "@/lib/mods/native-update-selection";
import {
  finishOneClickInstall,
  oneClickToastId,
  startOneClickInstall,
} from "@/lib/one-click-installs";
import { usePersistedStore } from "@/lib/store";
import { findLocalMod } from "@/lib/store/selectors";
import type { NativeSourceLink } from "@/types/generated/NativeSourceLink";
import type { NativeSourceMod } from "@/types/generated/NativeSourceMod";
import type { NativeSourceSummary } from "@/types/generated/NativeSourceSummary";
import { type ModDownloadItem, ModStatus } from "@/types/mods";

const LINK_EVENT = "native-source-link-requested";
const ENTRY_POINT: ModEntryPoint = "source_link";

type InstallLink = Extract<NativeSourceLink, { kind: "install" }>;

type AddRequest = {
  url: string;
  expectedSourceId?: string;
  reason?: string;
  resolve: (source: NativeSourceSummary | null) => void;
};

/**
 * Handles `sources/add` and `sources/install` links from a source's website.
 * Adding always goes through the reviewed add dialog; an install from a source
 * the user already added starts without asking, like a GameBanana 1-click.
 */
export const NativeSourceLinkHandler = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const downloadAndInstall = useLinkedModInstall();
  const [adding, setAdding] = useState<AddRequest | null>(null);
  const [choosing, setChoosing] = useState<NativeSourceMod | null>(null);

  const askToAdd = (request: Omit<AddRequest, "resolve">) =>
    new Promise<NativeSourceSummary | null>((resolve) =>
      setAdding({ ...request, resolve }),
    );

  const downloadRecord = (
    { source, listing, remoteId }: NativeSourceMod,
    selectedFiles: ModDownloadItem[],
    componentIds?: string[],
  ) => {
    const mod = toNativeModDto(source, listing, remoteId);
    downloadAndInstall({
      slug: remoteId,
      mod: componentIds
        ? { ...mod, source: { ...mod.source, componentIds } }
        : mod,
      selectedFiles,
      allFiles: nativeModDownloads(source, listing),
      entryPoint: ENTRY_POINT,
    });
  };

  const installRecord = (
    record: NativeSourceMod,
    artifactId: string | null,
  ) => {
    const { remoteId, listing } = record;
    if (!startOneClickInstall(remoteId, ENTRY_POINT)) return;
    navigate(`/mods/${remoteId}`);

    const libraryMod = findLocalMod(
      usePersistedStore.getState().localMods,
      remoteId,
    );
    if (libraryMod) {
      const installed = libraryMod.status === ModStatus.Installed;
      createModToast(
        oneClickToastId(remoteId),
        libraryMod,
        installed ? "on" : "off",
      ).notice(
        t(
          installed
            ? "mods.deepLinkAlreadyInstalled"
            : "mods.installToast.inLibrary",
          { name: listing.title },
        ),
      );
      finishOneClickInstall(remoteId);
      return;
    }

    const release = listing.release;
    const files = nativeModDownloads(record.source, listing);
    if (release?.installation.mode === "components") {
      const componentIds = linkedComponentIds(release.installation, artifactId);
      if (componentIds) {
        downloadRecord(
          record,
          nativeComponentDownloads(release.installation, componentIds, files),
          componentIds,
        );
      } else {
        setChoosing(record);
      }
      return;
    }

    // Files list the release's artifacts in order, so they share an index.
    const linked = release?.artifacts.findIndex(({ id }) => id === artifactId);
    const selected =
      linked !== undefined && linked >= 0
        ? [files[linked]]
        : files.length === 1
          ? files
          : null;
    if (selected) {
      downloadRecord(record, selected);
    } else {
      setChoosing(record);
    }
  };

  const resolveInstall = async (link: InstallLink) => {
    let target = await resolveNativeSourceLink(link);

    if (target.status === "notAdded") {
      const added = await askToAdd({
        url: link.descriptorUrl,
        expectedSourceId: link.sourceId,
        reason: t("modSources.linkAddReason"),
      });
      if (!added) return;
      target = await resolveNativeSourceLink(link);
    }

    if (target.status === "disabled") {
      const { sourceKey } = target;
      const name =
        (await listNativeSources()).find((source) => source.key === sourceKey)
          ?.descriptor.name ?? link.sourceId;
      const accepted = await confirm({
        title: t("modSources.linkEnableTitle", { name }),
        body: t("modSources.linkEnableBody", { name }),
        actionButton: t("modSources.enableAction"),
      });
      if (!accepted) return;
      await setNativeSourceEnabled(sourceKey, true);
      await queryClient.invalidateQueries({
        queryKey: NATIVE_SOURCES_QUERY_KEY,
      });
      target = await resolveNativeSourceLink(link);
    }

    if (target.status !== "ready") {
      throw new ProviderError("The linked source could not be found");
    }
    try {
      installRecord(target.record, link.artifactId);
    } catch (error) {
      finishOneClickInstall(target.record.remoteId);
      throw error;
    }
  };

  const handleLink = async (link: NativeSourceLink) => {
    try {
      if (link.kind === "install") {
        await resolveInstall(link);
        return;
      }
      const added = await askToAdd({ url: link.descriptorUrl });
      if (added) navigate(`/mods?source=${added.key}`);
    } catch (error) {
      logger
        .withMetadata({ feature: "source_link", kind: link.kind })
        .withError(error)
        .error("Failed to handle mod source link");
      toast.error(t("modSources.linkFailed"), {
        description: getErrorMessage(error),
      });
    }
  };

  // Registered once, so it must read current values rather than captured ones.
  const handleRef = useRef(handleLink);
  handleRef.current = handleLink;

  // One link at a time: the add dialog holds a single request.
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    // Rust holds the links, so one that started the app is not lost before
    // this listener exists.
    const drain = () => {
      queueRef.current = queueRef.current.then(async () => {
        try {
          const links = await invoke<NativeSourceLink[]>(
            "take_pending_native_source_links",
          );
          for (const link of links) {
            await handleRef.current(link);
          }
        } catch (error) {
          logger
            .withError(error)
            .error("Failed to read pending mod source links");
        }
      });
    };

    const unlisten = listen<null>(LINK_EVENT, drain);
    unlisten.then(drain, (error) => {
      logger.withError(error).error("Failed to listen for mod source links");
      drain();
    });

    return () => {
      unlisten.then((dispose) => dispose()).catch(() => undefined);
    };
  }, []);

  const closeChoice = () => {
    if (choosing) finishOneClickInstall(choosing.remoteId);
    setChoosing(null);
  };
  const release = choosing?.listing.release;
  const choiceFiles = choosing
    ? nativeModDownloads(choosing.source, choosing.listing)
    : [];

  return (
    <>
      {adding && (
        <AddModSourceDialog
          expectedSourceId={adding.expectedSourceId}
          initialUrl={adding.url}
          key={adding.url}
          onAdded={adding.resolve}
          onOpenChange={(open) => {
            if (open) return;
            adding.resolve(null);
            setAdding(null);
          }}
          open
          reason={adding.reason}
        />
      )}
      {choosing &&
        (release?.installation.mode === "components" ? (
          <MultiFileDownloadDialog
            components={{
              installation: release.installation,
              onConfirm: async (componentIds) => {
                downloadRecord(
                  choosing,
                  nativeComponentDownloads(
                    release.installation,
                    componentIds,
                    choiceFiles,
                  ),
                  componentIds,
                );
                setChoosing(null);
              },
            }}
            files={choiceFiles}
            isOpen
            modName={choosing.listing.title}
            onClose={closeChoice}
          />
        ) : (
          <MultiFileDownloadDialog
            files={choiceFiles}
            isOpen
            modName={choosing.listing.title}
            onClose={closeChoice}
            onDownload={(selected) => {
              setChoosing(null);
              downloadRecord(choosing, selected);
            }}
          />
        ))}
    </>
  );
};
