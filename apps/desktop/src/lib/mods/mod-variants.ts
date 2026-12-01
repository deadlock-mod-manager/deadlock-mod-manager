import type {
  LocalMod,
  ModDownloadItem,
  ModFile,
  ModFileTree,
} from "@/types/mods";
import type { VpkManifest } from "@/types/profiles";

/**
 * `downloads` lists every file the mod offers, so it only stands in when no
 * selection was ever recorded.
 */
export const getQueuedDownloads = (mod: LocalMod): ModDownloadItem[] =>
  mod.selectedDownloads?.length ? mod.selectedDownloads : (mod.downloads ?? []);

export const previousInstallSelection = (
  mod: Pick<LocalMod, "remoteId" | "installedVpks" | "installedFileTree">,
  manifest?: VpkManifest,
): ModFileTree | undefined => {
  const entry = manifest?.mods[mod.remoteId];
  const wasInstalled =
    (mod.installedVpks?.length ?? 0) > 0 ||
    (entry?.disabledVpks.length ?? 0) > 0;
  return wasInstalled ? mod.installedFileTree : undefined;
};

/**
 * A VPK's path inside its archive, whichever form the tree stored it in. Same
 * as `relative_path` in file_tree.rs; compare the results case-insensitively.
 */
export const vpkPathInArchive = ({
  path,
  archive_name,
}: Pick<ModFile, "path" | "archive_name">): string => {
  const slashed = path.replaceAll("\\", "/");
  const prefix = `${archive_name}/`;
  return slashed.startsWith(prefix) ? slashed.slice(prefix.length) : slashed;
};

export const vpksPerArchive = (
  files: readonly ModFile[],
): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const file of files) {
    counts.set(file.archive_name, (counts.get(file.archive_name) ?? 0) + 1);
  }
  return counts;
};

/** Selected downloads with one VPK each need no further file choice. */
export const requiresFileSelection = (tree: ModFileTree): boolean => {
  if (!tree.has_multiple_files) return false;
  const archives = new Set<string>();
  for (const file of tree.files) {
    if (!file.archive_name || archives.has(file.archive_name)) return true;
    archives.add(file.archive_name);
  }
  return false;
};

export const deriveActiveArchiveNames = (mod: LocalMod | null): Set<string> => {
  const names = new Set<string>();
  const files = mod?.installedFileTree?.files ?? [];
  for (const f of files) {
    if (f.is_selected && f.archive_name) names.add(f.archive_name);
  }
  // A tree that lists files but selects none is an explicit empty selection,
  // not missing data, so the stale fallbacks below must not resurrect it.
  if (files.length > 0 && !files.some((f) => f.is_selected)) {
    return names;
  }
  if (names.size === 0 && mod?.activeVariantArchive) {
    for (const part of mod.activeVariantArchive.split(",")) {
      if (part) names.add(part);
    }
  }
  // Only usable when nothing is known about the files on disk: the list keeps
  // archives that were downloaded once but later deselected.
  if (
    names.size === 0 &&
    files.length === 0 &&
    mod?.selectedDownloads &&
    mod.selectedDownloads.length > 0
  ) {
    for (const d of mod.selectedDownloads) {
      names.add(d.name);
    }
  }
  return names;
};

// Active archives the live list dropped still need a row to be unchecked;
// deselecting reads only the name.
export const withUnlistedActiveArchives = (
  downloads: ModDownloadItem[],
  activeArchiveNames: Set<string>,
): ModDownloadItem[] => {
  const listed = new Set(downloads.map((d) => d.name));
  const unlisted = [...activeArchiveNames]
    .filter((name) => !listed.has(name))
    .map(
      (name): ModDownloadItem => ({
        name,
        url: "",
        size: 0,
        createdAt: null,
        updatedAt: null,
        md5Checksum: null,
      }),
    );
  return [...downloads, ...unlisted];
};

/**
 * How many variants are currently active. Prefers archive-level counting, but
 * mods installed before variant tracking existed carry no archive names, so we
 * fall back to the enabled files on disk.
 */
export const deriveActiveVariantCount = (mod: LocalMod | null): number => {
  const archiveNames = deriveActiveArchiveNames(mod);
  if (archiveNames.size > 0) {
    return archiveNames.size;
  }
  const files = mod?.installedFileTree?.files ?? [];
  const enabledFiles = files.filter((f) => f.is_selected).length;
  if (enabledFiles > 0) {
    return enabledFiles;
  }
  if (files.length > 0) {
    return 0;
  }
  return mod?.installedVpks?.length ?? 0;
};

/**
 * The archives the user picked in the download dialog. Empty when the mod only
 * ever offered one download, because then nothing was chosen and there is no
 * decision to carry over.
 */
type DownloadTimeChoice = Pick<
  LocalMod,
  "downloads" | "selectedDownloads" | "activeVariantArchive"
>;

const deriveDownloadTimeArchiveNames = (
  mod: DownloadTimeChoice | null,
): Set<string> => {
  const names = new Set<string>();
  if ((mod?.downloads?.length ?? 0) <= 1) {
    return names;
  }
  for (const d of mod?.selectedDownloads ?? []) {
    if (d.name) {
      names.add(d.name);
    }
  }
  if (names.size === 0 && mod?.activeVariantArchive) {
    for (const part of mod.activeVariantArchive.split(",")) {
      if (part) {
        names.add(part);
      }
    }
  }
  return names;
};

/**
 * Turns the variant picked during download into a file selection, so enabling a
 * mod does not ask the same question twice. Returns null when the choice cannot
 * be applied - no choice was ever made, or none of the files on disk belong to
 * the chosen archives - and the file selector has to be shown after all.
 */
export const applyDownloadTimeSelection = (
  mod: DownloadTimeChoice | null,
  fileTree: ModFileTree,
): ModFileTree | null => {
  const chosen = deriveDownloadTimeArchiveNames(mod);
  if (chosen.size === 0) {
    return null;
  }

  const files = fileTree.files.map((f) => ({
    ...f,
    is_selected: !!f.archive_name && chosen.has(f.archive_name),
  }));

  if (!files.some((f) => f.is_selected)) {
    return null;
  }

  return { ...fileTree, files };
};

export const deriveFilesForArchive = (
  mod: LocalMod,
  archiveName: string,
): ModFile[] =>
  (mod.installedFileTree?.files ?? []).filter(
    (f) => f.archive_name === archiveName,
  );

// A replaced upload isn't reused: the tree may miss its files, and only a mod
// update replaces the parked ones. Nor is a tree with entries without an
// archive, since any of them may be this archive's file.
export const deriveReusableFilesForArchive = (
  mod: LocalMod,
  archive: ModDownloadItem,
): ModFile[] => {
  const stored = mod.selectedDownloads?.find((d) => d.name === archive.name);
  const isSameUpload =
    stored?.url === archive.url &&
    (!stored.md5Checksum ||
      !archive.md5Checksum ||
      stored.md5Checksum === archive.md5Checksum);
  const isFullyTagged = (mod.installedFileTree?.files ?? []).every(
    (f) => f.archive_name,
  );
  return isSameUpload && isFullyTagged
    ? deriveFilesForArchive(mod, archive.name)
    : [];
};
