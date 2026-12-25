import type { HeroContent } from "@deadlock-mods/hero-parser";
import type { ModEntryPoint } from "@/lib/analytics/schema";
import type { ModDto } from "@deadlock-mods/shared";
import type { z } from "zod";
import { ModDownloadDtoSchema } from "@deadlock-mods/shared";
import type { VpkParsed } from "@deadlock-mods/vpk-parser";
import type { NativeSourceProvenance } from "@/types/generated/NativeSourceProvenance";
import type { NativeSourceInstallation } from "@/types/generated/NativeSourceInstallation";

// Individual download item type extracted from ModDownloadDto schema
export type ModDownloadItem = z.infer<typeof ModDownloadDtoSchema>;

/** Who is serving a download's bytes; mirrors the backend's `DownloadSource`. */
export type DownloadSource = "gameBanana" | "other";

/** A failure on the download server's side; mirrors `DownloadFailureReason`. */
export type DownloadFailureReason = "sourceBusy" | "stalled";

export type DownloadFailure = {
  reason: DownloadFailureReason;
  retryAfterSecs: number | null;
};

export type Progress = {
  progress: number;
  progressTotal: number;
  total: number;
  transferSpeed: number;
  percentage: number;
  source?: DownloadSource | null;
};

export enum ModStatus {
  Downloading = "downloading",
  Extracting = "extracting",
  Paused = "paused",
  Downloaded = "downloaded",
  FailedToDownload = "failedToDownload",
  Installing = "installing",
  Installed = "installed",
  FailedToInstall = "failedToInstall",
  Removing = "removing",
  Removed = "removed",
  FailedToRemove = "failedToRemove",
  Error = "error",
}

export interface LocalMod extends ModDto {
  /** Accepted source and exact installed content, retained after source removal. */
  source?: NativeSourceProvenance;
  metadataPending?: boolean;
  status: ModStatus;
  downloadedAt?: Date;
  downloads?: ModDownloadItem[];
  selectedDownloads?: ModDownloadItem[];
  activeVariantArchive?: string;
  /** `vpkKey`s of the version the user chose on Hero Skins before installing. */
  chosenVpks?: string[];
  installedVpks?: string[];
  installedFileTree?: ModFileTree;
  installOrder?: number;
  detectedHero?: string | null;
  /** What the mod's VPKs change, from the same scan as `detectedHero`. */
  detectedContent?: HeroContent | null;
  heroOverride?: string | null;
  usesCriticalPaths?: boolean;
  // Unix seconds of the update the user chose to skip.
  skippedUpdateAt?: number;
  skippedSourceRevision?: string;
  // Original names of VPKs the manifest claims but the user deleted. A mod
  // with any is broken until it is reinstalled or removed.
  missingVpks?: string[];
  // `<source>/<mod id>` for a mod installed from an allowlisted mod site.
  installSource?: string;
  /** Downloaded by squad reception and not yet accepted or installed; reception may remove it. */
  downloadedForSquad?: boolean;
}

export interface DownloadableMod extends Omit<LocalMod, "status"> {
  onStart: () => void;
  onProgress: (progress: Progress) => void;
  onComplete: (path: string) => void;
  onError: (error: Error) => void;
  profileFolder?: string | null;
  analyticsEntryPoint?: ModEntryPoint;
  analyticsOperationKind?: "download" | "reinstall" | "retry";
}

export interface FontInfo {
  fileName: string;
  fontName: string;
}

export type InstallableMod = {
  id: string;
  name: string;
  installed_vpks: string[];
  file_tree?: ModFileTree;
};

export interface ModFile {
  name: string;
  path: string;
  size: number;
  is_selected: boolean;
  archive_name: string;
}

export interface ModFileTree {
  files: ModFile[];
  total_files: number;
  has_multiple_files: boolean;
}

export interface LocalModWithFiles extends LocalMod {
  file_tree?: ModFileTree;
}

// Types for local addon analysis
export interface LocalAddonInfo {
  filePath: string;
  fileName: string;
  /** The file's place in the profile: `pak01_dir.vpk` or `addons2/pak01_dir.vpk`. */
  locator: string;
  vpkParsed: VpkParsed;
  remoteId?: string; // Will be populated by API call
  /** The mod the profile's manifest assigns this exact file to. */
  manifestModId?: string;
  /** Named `pak##_dir.vpk`, the only files the game loads. */
  hasEnabledVpkName: boolean;
  matchInfo?: {
    fileId?: string;
    sourcePath?: string;
    certainty: number;
    matchType: "sha256" | "contentSignature" | "fastHashAndSize" | "merkleRoot";
    modName?: string;
    modAuthor?: string;
    alternativeMatches?: Array<{
      id: string;
      modName: string;
      modAuthor: string;
    }>;
  };
}

export interface AnalyzeAddonsResult {
  addons: LocalAddonInfo[];
  totalCount: number;
  errors: string[];
}

// Progress reporting for addon analysis
export interface AddonAnalysisProgress {
  step: "scanning" | "parsing" | "analyzing_hashes" | "complete";
  stepDescription: string;
  filesFound?: number;
  currentFile?: number;
  currentFileName?: string;
  totalProgress: number; // 0-100
}

export interface ProfileImportMod {
  installedSource?: NativeSourceProvenance;
  sourceComponentIds?: string[];
  enabled?: boolean;
  modId: string;
  modName: string;
  downloadFiles: Array<{
    url: string;
    name: string;
    size: number;
  }>;
  fileTree?: ModFileTree;
  installedVpks?: string[];
  /** The installed version's file tree, kept with its update backup. */
  installedFileTree?: ModFileTree;
  isMap?: boolean;
}

export interface ProfileImportProgressEvent {
  currentStep: string; // "downloading" | "installing" | "complete"
  currentModIndex: number;
  totalMods: number;
  currentModName: string;
  overallProgress: number; // 0-100
}

export interface InstalledModInfo {
  modId: string;
  modName: string;
  installedVpks: string[];
  fileTree?: ModFileTree;
}

export interface ProfileImportResult {
  profileFolder: string;
  succeeded: string[];
  failed: Array<[string, string]>;
  installedMods: InstalledModInfo[];
}

export interface BatchUpdateResult {
  backupName: string;
  succeeded: string[];
  failed: Array<[string, string]>;
  installedMods: InstalledModInfo[];
  vpkMappings?: Array<[string, string[]]>;
  /** Mods left untouched until the user picks their VPKs from `fileTree`. */
  selectionRequired: PendingSelection[];
}

/** A mod whose saved VPK choice fits none of its new archives. */
export interface PendingSelection {
  modId: string;
  modName: string;
  fileTree: ModFileTree;
}

export interface BatchUpdateProgressEvent {
  currentStep: string;
  currentModIndex: number;
  totalMods: number;
  currentModId: string;
  currentModName: string;
  overallProgress: number;
}

export interface UpdateProgress {
  currentStep: string;
  modIds: string[];
  currentModId?: string;
  currentMod?: string;
  downloadPercentage?: number;
  backupPercentage?: number;
  completedMods: number;
  totalMods: number;
  overallProgress: number;
  isBackingUp?: boolean;
  isDownloading: boolean;
  isInstalling: boolean;
}

export interface UpdatableMod {
  mod: ModDto & { source?: NativeSourceProvenance };
  nativeInstallation?: NativeSourceInstallation;
  nativeSelectionRequired?: boolean;
  // Unix seconds of the detected update; absent for forced updates.
  updatedAt?: number;
  downloads: ModDownloadItem[];
  selectedDownloads: ModDownloadItem[];
  selectedFileTree?: ModFileTree;
}

export type ModUpdateCandidate = Pick<
  UpdatableMod,
  "mod" | "updatedAt" | "downloads" | "nativeInstallation"
>;
