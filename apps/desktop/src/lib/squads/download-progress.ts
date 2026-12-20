import { isDownloadComplete } from "@/lib/download/status";
import { getQueuedDownloads } from "@/lib/mods/mod-variants";
import { type LocalMod, ModStatus } from "@/types/mods";

/** `totalBytes` is zero when the size is not known. */
export type SkinDownload = {
  percent: number;
  doneBytes: number;
  totalBytes: number;
};

/** The backend's percentage covers every file of the skin's download. */
export const skinDownload = (
  mod: Pick<LocalMod, "status" | "downloads" | "selectedDownloads"> | undefined,
  percentage: number | undefined,
): SkinDownload => {
  if (!mod) return { percent: 0, doneBytes: 0, totalBytes: 0 };
  const totalBytes = getQueuedDownloads(mod).reduce(
    (total, file) => total + file.size,
    0,
  );
  const percent =
    mod.status === ModStatus.Extracting || isDownloadComplete(mod.status)
      ? 100
      : Math.min(100, percentage ?? 0);
  return { percent, doneBytes: (totalBytes * percent) / 100, totalBytes };
};

export const combineDownloads = (
  downloads: readonly SkinDownload[],
): SkinDownload => {
  if (downloads.some((download) => download.totalBytes === 0)) {
    const percent =
      downloads.reduce((total, download) => total + download.percent, 0) /
      downloads.length;
    return { percent, doneBytes: 0, totalBytes: 0 };
  }
  const doneBytes = downloads.reduce(
    (sum, { doneBytes }) => sum + doneBytes,
    0,
  );
  const totalBytes = downloads.reduce(
    (sum, { totalBytes }) => sum + totalBytes,
    0,
  );
  return {
    percent: totalBytes > 0 ? (doneBytes / totalBytes) * 100 : 0,
    doneBytes,
    totalBytes,
  };
};
