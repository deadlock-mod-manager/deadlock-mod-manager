import { ModStatus } from "@/types/mods";

export const isDownloadInProgress = (status: ModStatus) =>
  status === ModStatus.Downloading ||
  status === ModStatus.Extracting ||
  status === ModStatus.Paused;

/** Downloading or extracting now; nothing resumes a paused download on its own. */
export const isDownloadRunning = (status: ModStatus) =>
  status === ModStatus.Downloading || status === ModStatus.Extracting;

// Installation/removal outcomes still refer to successfully downloaded files.
export const isDownloadComplete = (status: ModStatus) =>
  status === ModStatus.Downloaded ||
  status === ModStatus.Installing ||
  status === ModStatus.Installed ||
  status === ModStatus.FailedToInstall ||
  status === ModStatus.Removing ||
  status === ModStatus.Removed ||
  status === ModStatus.FailedToRemove;

export const isDownloadFailed = (status: ModStatus) =>
  status === ModStatus.FailedToDownload || status === ModStatus.Error;

/** Settled with its files on disk, ready for an install. */
export const isOnDisk = (status: ModStatus) =>
  status === ModStatus.Downloaded ||
  status === ModStatus.Installed ||
  status === ModStatus.FailedToInstall;

/** A transfer or file change is under way, so the mod cannot go on yet. */
export const isModBusy = (status: ModStatus) =>
  isDownloadInProgress(status) ||
  status === ModStatus.Installing ||
  status === ModStatus.Removing;

/** Not in the library, or a cancelled or failed download left it there to download again. */
export const awaitsDownload = (status: ModStatus | undefined): boolean =>
  status === undefined || status === ModStatus.FailedToDownload;
