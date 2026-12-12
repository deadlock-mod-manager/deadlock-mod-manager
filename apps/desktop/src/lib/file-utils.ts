import { appLocalDataDir, join } from "@tauri-apps/api/path";
import {
  BaseDirectory,
  exists,
  mkdir,
  remove,
  writeFile,
} from "@tauri-apps/plugin-fs";
import { ARCHIVE_PATTERN, VPK_PATTERN } from "./file-patterns";
import { getRuntimeBootstrap } from "./runtime-bootstrap";

export interface FileSystemEntry {
  name: string;
  isFile: boolean;
  isDirectory: boolean;
  createReader?: () => DirectoryReader;
  file?: (callback: (file: File) => void) => void;
}

export interface DirectoryReader {
  readEntries: (callback: (entries: FileSystemEntry[]) => void) => void;
}

export type DataTransferItemWithEntry = DataTransferItem & {
  webkitGetAsEntry?: () => FileSystemEntry | null;
};

type FileWithPath = File & {
  webkitRelativePath?: string;
};

export type DetectedSource =
  | { kind: "archive"; file: File }
  | { kind: "vpk"; file: File }
  // Loose VPKs imported as one mod, each a part Manage files can turn off.
  | { kind: "vpks"; files: File[] };

// A VPK or archive Rust staged, from DeadlockForge or a mod site, placed
// natively rather than read through the renderer.
export type StagedSource = { kind: "staged"; path: string; fileName: string };

/** The live bridge HUD mod, built from the installed game by the backend. */
type LiveBridgeSource = { kind: "liveBridge" };

/** The Squads icon HUD, built from the installed game at launch. */
type SquadsHudSource = { kind: "squadsHud" };

export type ModSource =
  | DetectedSource
  | StagedSource
  | LiveBridgeSource
  | SquadsHudSource;

/**
 * File utility functions
 */
const getFileName = (file: File): string =>
  (file as FileWithPath).webkitRelativePath || file.name;

export const getFileBaseName = (file: File): string => {
  const resolvedName = getFileName(file);
  const segments = resolvedName.split(/[\\/]/).filter(Boolean);

  return segments.at(-1) || file.name || "mod";
};

export const fileToBytes = async (file: File): Promise<Uint8Array> =>
  new Uint8Array(await file.arrayBuffer());

// A file on disk known only by its path, from the picker or a staged drop.
type PathBackedFile = File & { path?: string };

export const createPathBackedFile = (filePath: string): File => {
  const fileName = filePath.split(/[\\/]/).filter(Boolean).at(-1) ?? "mod";
  const file = new File([], fileName) as PathBackedFile;
  file.path = filePath;
  return file;
};

export const getSourceFilePath = (file: File): string | null => {
  const filePath = (file as PathBackedFile).path;
  return typeof filePath === "string" && filePath.length > 0 ? filePath : null;
};

export const ensureDirectory = async (absolutePath: string): Promise<void> => {
  if (!(await exists(absolutePath, { baseDir: BaseDirectory.AppLocalData }))) {
    await mkdir(absolutePath, {
      recursive: true,
      baseDir: BaseDirectory.AppLocalData,
    });
  }
};

export const writeFileBytes = async (
  absolutePath: string,
  data: Uint8Array,
): Promise<void> =>
  writeFile(absolutePath, data, { baseDir: BaseDirectory.AppLocalData });

const WRITE_CHUNK_BYTES = 8 * 1024 * 1024;

// Written in slices: a mod can be close to a gigabyte, and holding it whole in
// the renderer, then sending it in one IPC body, can crash the webview.
export const writeFileInChunks = async (
  absolutePath: string,
  file: Blob,
  onProgress?: (written: number, total: number) => void,
): Promise<void> => {
  let offset = 0;
  do {
    const chunk = await file
      .slice(offset, offset + WRITE_CHUNK_BYTES)
      .arrayBuffer();
    await writeFile(absolutePath, new Uint8Array(chunk), {
      append: offset > 0,
      baseDir: BaseDirectory.AppLocalData,
    });
    offset += WRITE_CHUNK_BYTES;
    onProgress?.(Math.min(offset, file.size), file.size);
  } while (offset < file.size);
};

const stagedDropsDirectory = async (): Promise<string> =>
  join(
    (await getRuntimeBootstrap()).appDataPath ?? (await appLocalDataDir()),
    "dropped-mods",
  );

export const discardStagedDrops = async (): Promise<void> => {
  const directory = await stagedDropsDirectory();
  if (await exists(directory, { baseDir: BaseDirectory.AppLocalData })) {
    await remove(directory, {
      recursive: true,
      baseDir: BaseDirectory.AppLocalData,
    });
  }
};

/**
 * Flushes dropped files to disk as soon as they are dropped, so the rest of the
 * import handles them by path, like files chosen in the picker. Only the latest
 * drop is kept.
 */
export const stageDroppedFiles = async (
  files: File[],
  onProgress?: (written: number, total: number) => void,
): Promise<File[]> => {
  await discardStagedDrops();
  const directory = await stagedDropsDirectory();
  await ensureDirectory(directory);
  const total = files.reduce((sum, file) => sum + file.size, 0);
  let written = 0;
  const staged: File[] = [];
  for (const file of files) {
    const stagedPath = await join(directory, getFileBaseName(file));
    await writeFileInChunks(stagedPath, file, (done) =>
      onProgress?.(written + done, total),
    );
    written += file.size;
    staged.push(createPathBackedFile(stagedPath));
  }
  return staged;
};

export const writeFileText = async (
  absolutePath: string,
  text: string,
): Promise<void> =>
  writeFile(absolutePath, new TextEncoder().encode(text), {
    baseDir: BaseDirectory.AppLocalData,
  });

export const fileToDataUrl = (file: File): Promise<string> =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });

/**
 * Detects the source type from uploaded files
 */
export const detectSource = (files: File[]): DetectedSource | null => {
  if (!files?.length) {
    return null;
  }

  const validFiles = files.filter(Boolean);
  // The parts share one folder, so a second file with the same name (Windows
  // ignores case) would overwrite the first.
  const seenNames = new Set<string>();
  const vpkFiles = validFiles.filter((file) => {
    const name = getFileBaseName(file);
    if (!VPK_PATTERN.test(name) || seenNames.has(name.toLowerCase())) {
      return false;
    }
    seenNames.add(name.toLowerCase());
    return true;
  });

  if (vpkFiles.length > 1) {
    return { kind: "vpks", files: vpkFiles };
  }
  if (vpkFiles.length === 1) {
    return { kind: "vpk", file: vpkFiles[0] };
  }

  const archiveFile = validFiles.find((file) =>
    ARCHIVE_PATTERN.test(getFileBaseName(file)),
  );
  if (archiveFile) {
    return { kind: "archive", file: archiveFile };
  }

  return null;
};

/**
 * One archive is one mod, so it can't be added alongside other mod files.
 * Other files, such as a readme in a dropped folder, don't count.
 */
export const combinesArchives = (files: File[]): boolean => {
  const names = files.map(getFileBaseName);
  const archives = names.filter((name) => ARCHIVE_PATTERN.test(name)).length;
  const vpks = names.filter((name) => VPK_PATTERN.test(name)).length;
  return archives > 0 && archives + vpks > 1;
};

export const sourceFiles = (source: DetectedSource): File[] =>
  source.kind === "vpks" ? source.files : [source.file];

/**
 * Recursively reads files from DataTransfer items
 */
export const readFromDataTransferItems = async (
  items: ArrayLike<DataTransferItem>,
): Promise<File[]> => {
  const promises: Promise<File[]>[] = [];

  const processEntry = async (
    entry: FileSystemEntry,
    basePath = "",
  ): Promise<File[]> => {
    if (!entry) {
      return [];
    }

    if (entry.isFile && entry.file) {
      return new Promise<File[]>((resolve) => {
        entry.file!((file: File) => {
          const fileWithPath = file as FileWithPath;
          fileWithPath.webkitRelativePath = basePath + file.name;
          resolve([fileWithPath]);
        });
      });
    }

    if (entry.isDirectory && entry.createReader) {
      const reader = entry.createReader();
      return new Promise<File[]>((resolve) => {
        const allEntries: FileSystemEntry[] = [];

        const readEntries = (): void => {
          reader.readEntries(async (batch: FileSystemEntry[]) => {
            if (batch.length) {
              allEntries.push(...batch);
              readEntries();
            } else {
              const nestedFiles = await Promise.all(
                allEntries.map((e) =>
                  processEntry(e, `${basePath + entry.name}/`),
                ),
              );
              resolve(nestedFiles.flat());
            }
          });
        };

        readEntries();
      });
    }

    return [];
  };

  for (const item of Array.from(items)) {
    const typedItem = item as DataTransferItemWithEntry;
    const entry = typedItem.webkitGetAsEntry?.() ?? null;

    if (entry) {
      promises.push(processEntry(entry));
    } else if (item.kind === "file") {
      const file = item.getAsFile();
      if (file) {
        promises.push(Promise.resolve([file]));
      }
    }
  }

  const fileArrays = await Promise.all(promises);
  return fileArrays.flat();
};
