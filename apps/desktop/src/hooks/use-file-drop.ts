import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CombinedArchiveError,
  resolveDroppedModSource,
} from "@/lib/dropped-file-source";
import { useProgress } from "@/components/downloads/progress-indicator";
import { createLogger } from "@/lib/logger";
import {
  type DetectedSource,
  combinesArchives,
  createPathBackedFile,
  detectSource,
  getSourceFilePath,
  readFromDataTransferItems,
  sourceFiles,
  stageDroppedFiles,
} from "@/lib/file-utils";

const logger = createLogger("use-file-drop");

// Each drop clears the staging folder, so a second one would delete the first
// one's files while they are still being copied. Shared by every drop target.
let dropInFlight = false;

export const pickModFiles = async (
  filterName: string,
  extensions = ["vpk", "zip", "rar", "7z"],
): Promise<File[] | null> => {
  const selected = await openDialog({
    multiple: true,
    filters: [{ name: filterName, extensions }],
  });
  return selected?.length ? selected.map(createPathBackedFile) : null;
};

const readStringItem = (item: DataTransferItem): Promise<string> =>
  new Promise((resolve) => {
    item.getAsString((value) => resolve(value));
  });

const readStringPayloads = async (items: DataTransferItem[]) => {
  const stringItems = items.filter((item) => item.kind === "string");
  const payloads = await Promise.all(
    stringItems.map(async (item) => ({
      type: item.type || "unknown",
      value: await readStringItem(item),
    })),
  );

  return payloads.filter((payload) => payload.value.trim().length > 0);
};

const parseFileUri = (value: string): string | null => {
  try {
    const url = new URL(value);
    if (url.protocol !== "file:") {
      return null;
    }

    const decodedPath = decodeURIComponent(url.pathname);
    const normalizedPath = /^\/[a-zA-Z]:\//.test(decodedPath)
      ? decodedPath.slice(1)
      : decodedPath;

    if (url.hostname && url.hostname !== "localhost") {
      return `//${url.hostname}${normalizedPath}`;
    }

    return normalizedPath;
  } catch {
    return null;
  }
};

const isAbsoluteLocalPath = (value: string): boolean => {
  if (value.startsWith("\\\\") || value.startsWith("//")) {
    return true;
  }
  if (value.startsWith("/")) {
    return true;
  }
  return /^[a-zA-Z]:[\\/]/.test(value);
};

const normalizeDroppedPath = (value: string): string | null => {
  if (!value) {
    return null;
  }

  if (value.startsWith("file://")) {
    return parseFileUri(value);
  }

  return isAbsoluteLocalPath(value) ? value : null;
};

const extractPathsFromStringPayloads = (
  payloads: Array<{ type: string; value: string }>,
): string[] => {
  const extractedPaths = new Set<string>();

  for (const payload of payloads) {
    if (payload.type === "text/uri-list") {
      for (const line of payload.value.split(/\r?\n/)) {
        const trimmedLine = line.trim();
        if (!trimmedLine || trimmedLine.startsWith("#")) {
          continue;
        }

        const normalizedPath = normalizeDroppedPath(trimmedLine);
        if (normalizedPath) {
          extractedPaths.add(normalizedPath);
        }
      }
      continue;
    }

    if (payload.type === "text/html") {
      const uriMatches = payload.value.match(/file:\/\/[^"'\s<>]+/g) ?? [];
      for (const uri of uriMatches) {
        const normalizedPath = normalizeDroppedPath(uri);
        if (normalizedPath) {
          extractedPaths.add(normalizedPath);
        }
      }
      continue;
    }

    if (payload.type === "text/plain" || payload.type === "text/x-moz-url") {
      for (const line of payload.value.split(/\r?\n/)) {
        const trimmedLine = line.trim();
        if (!trimmedLine) {
          continue;
        }

        const normalizedPath = normalizeDroppedPath(trimmedLine);
        if (normalizedPath) {
          extractedPaths.add(normalizedPath);
        }
      }
    }
  }

  return Array.from(extractedPaths);
};

// Live tests need the original file. A staged copy cannot receive rebuilds.
export const useDroppedSource = (
  onFilesDetected: (source: DetectedSource) => void,
  onError: (message: string) => void,
  mode: "stage" | "original" = "stage",
) => {
  const { t } = useTranslation();
  const { setProcessing } = useProgress();

  // A file read by the renderer is flushed to disk right away, so the import
  // only ever handles paths and never holds a large mod in memory.
  const stageSource = useCallback(
    async (source: DetectedSource): Promise<DetectedSource> => {
      // One drop gives either path-backed files or read ones, never a mix.
      const files = sourceFiles(source);
      if (
        mode === "original" ||
        files.every((file) => getSourceFilePath(file))
      ) {
        return source;
      }

      const status =
        files.length === 1
          ? t("addMods.copyingDroppedFile", { name: files[0].name })
          : t("addMods.copyingDroppedFiles", { count: files.length });
      const total = files.reduce((sum, file) => sum + file.size, 0);
      setProcessing(true, status, { done: 0, total });
      try {
        const staged = await stageDroppedFiles(files, (done, total) =>
          setProcessing(true, status, { done, total }),
        );
        return source.kind === "vpks"
          ? { kind: "vpks", files: staged }
          : { ...source, file: staged[0] };
      } finally {
        setProcessing(false);
      }
    },
    [mode, setProcessing, t],
  );

  const handleDataTransfer = useCallback(
    async (dataTransfer: DataTransfer) => {
      if (dropInFlight) return;
      dropInFlight = true;
      try {
        const droppedFiles = Array.from(dataTransfer.files || []);
        const droppedItems = Array.from(dataTransfer.items || []);
        const droppedUriList = dataTransfer.getData("text/uri-list");

        logger.debug(
          "Drop event: files=%d items=%d uriList=%s",
          droppedFiles.length,
          droppedItems.length,
          Boolean(droppedUriList),
        );
        for (const file of droppedFiles) {
          logger.debug(
            "Dropped file: name=%s type=%s size=%d",
            file.name,
            file.type,
            file.size,
          );
        }

        let detectedSource: DetectedSource | null;

        try {
          const stringPayloads = await readStringPayloads(droppedItems);
          const extractedStringPaths =
            extractPathsFromStringPayloads(stringPayloads);

          detectedSource = await resolveDroppedModSource(droppedFiles, {
            getFilesFromItems: droppedItems.length
              ? () => readFromDataTransferItems(droppedItems)
              : undefined,
            getFilesFromUriList:
              droppedUriList || extractedStringPaths.length
                ? async () => {
                    const paths = droppedUriList
                      ? droppedUriList
                          .split(/\r?\n/)
                          .map((line) => line.trim())
                          .filter((line) => line && !line.startsWith("#"))
                          .map(normalizeDroppedPath)
                          .filter((path): path is string => Boolean(path))
                      : extractedStringPaths;

                    return paths.map(createPathBackedFile);
                  }
                : undefined,
          });
          if (detectedSource) {
            detectedSource = await stageSource(detectedSource);
          }
        } catch (error) {
          if (error instanceof CombinedArchiveError) {
            onError(t("addMods.oneArchiveAtATime"));
            return;
          }
          logger.withError(error).error("Failed to resolve dropped mod source");
          onError(t("addMods.failedToReadDroppedFiles"));
          return;
        }

        if (!detectedSource) {
          onError(
            `${t("addMods.unsupportedFiles")} ${t("addMods.supportedFormats")}`,
          );
          return;
        }

        onFilesDetected(detectedSource);
      } finally {
        dropInFlight = false;
      }
    },
    [onFilesDetected, onError, stageSource, t],
  );

  return { handleDataTransfer, stageSource };
};

export const useFileDrop = (
  onFilesDetected: (source: DetectedSource) => void,
  onError: (message: string) => void,
  mode: "stage" | "original" = "stage",
) => {
  const [isDragging, setIsDragging] = useState(false);
  const { t } = useTranslation();
  const { handleDataTransfer, stageSource } = useDroppedSource(
    onFilesDetected,
    onError,
    mode,
  );

  const preventDefaults = useCallback((event: Event) => {
    event.preventDefault();
  }, []);

  useEffect(() => {
    if (mode === "original") return;
    window.addEventListener("dragenter", preventDefaults, { passive: false });
    window.addEventListener("dragover", preventDefaults, { passive: false });
    window.addEventListener("drop", preventDefaults, { passive: false });

    return () => {
      window.removeEventListener("dragenter", preventDefaults);
      window.removeEventListener("dragover", preventDefaults);
      window.removeEventListener("drop", preventDefaults);
    };
  }, [mode, preventDefaults]);

  const handleDragEnter = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((event: React.DragEvent) => {
    if (
      event.relatedTarget instanceof Node &&
      event.currentTarget.contains(event.relatedTarget)
    )
      return;
    setIsDragging(false);
  }, []);

  const handleDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = "copy";
    }
  }, []);

  const handleDrop = useCallback(
    async (event: React.DragEvent) => {
      event.preventDefault();
      setIsDragging(false);
      await handleDataTransfer(event.dataTransfer);
    },
    [handleDataTransfer],
  );

  const handleFileSelect = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files || []);
      const detectedSource = detectSource(files);

      if (!detectedSource) {
        onError(
          `${t("addMods.unsupportedSelection")} ${t("addMods.supportedFormats")}`,
        );
        return;
      }

      try {
        onFilesDetected(await stageSource(detectedSource));
      } catch (error) {
        logger.withError(error).error("Failed to stage selected mod file");
        onError(t("addMods.failedToReadDroppedFiles"));
      }
    },
    [onFilesDetected, onError, stageSource, t],
  );

  const openTauriFilePicker = useCallback(async () => {
    const selected = await pickModFiles(t("common.mods"));
    if (!selected) return;
    if (combinesArchives(selected)) {
      onError(t("addMods.oneArchiveAtATime"));
      return;
    }

    const detectedSource = detectSource(selected);

    if (!detectedSource) {
      onError(
        `${t("addMods.unsupportedSelection")} ${t("addMods.supportedFormats")}`,
      );
      return;
    }

    onFilesDetected(detectedSource);
  }, [onFilesDetected, onError, t]);

  return {
    isDragging,
    dragHandlers: {
      onDragEnter: handleDragEnter,
      onDragLeave: handleDragLeave,
      onDragOver: handleDragOver,
      onDrop: handleDrop,
    },
    onFileSelect: handleFileSelect,
    openTauriFilePicker,
  };
};
