import { GITHUB_REPO } from "@/lib/constants";
import type {
  DetectedArchitecture,
  DetectedOS,
  PlatformDownload,
} from "@/types/releases";

const getInstallerPriority = (download: PlatformDownload): number => {
  if (download.platform === "windows") {
    switch (download.installerType) {
      case "exe":
        return 0;
      case "msi":
        return 1;
      default:
        return 2;
    }
  }

  if (download.platform === "linux") {
    switch (download.installerType) {
      case "flatpak":
        return 0;
      case "deb":
        return 1;
      case "rpm":
        return 2;
      case "appimage":
        return 3;
      default:
        return 4;
    }
  }

  return 0;
};

export const getDownloadRuntime = (download: PlatformDownload): "wry" | "cef" =>
  download.runtime ??
  (/(?:^|[._-])cef(?:[._-]|$)/i.test(download.filename) ? "cef" : "wry");

export const selectRecommendedDownload = (
  downloads: PlatformDownload[],
  os: DetectedOS,
  architecture: DetectedArchitecture,
): PlatformDownload | null => {
  if (os === "unknown") {
    return null;
  }

  const eligibleDownloads = getPlatformInstallers(downloads, os);

  if (architecture !== "unknown") {
    const exactArchitecture = eligibleDownloads.find(
      (download) => download.architecture === architecture,
    );
    if (exactArchitecture) {
      return exactArchitecture;
    }
  }

  if (os === "macos") {
    const universalDownload = eligibleDownloads.find(
      (download) => download.architecture === "universal",
    );
    if (universalDownload) {
      return universalDownload;
    }
  }

  return eligibleDownloads[0] ?? null;
};

/** macOS builds started shipping later than the others, so older releases have none. */
export const hasMacDownload = (downloads: PlatformDownload[]): boolean =>
  downloads.some(
    (download) =>
      download.platform === "macos" && download.installerType === "dmg",
  );

const isSignatureFile = (download: PlatformDownload): boolean =>
  download.installerType === "sig" ||
  download.filename.toLowerCase().endsWith(".sig");

export const findSignatureFor = (
  downloads: PlatformDownload[],
  download: PlatformDownload,
): PlatformDownload | null =>
  downloads.find(
    (candidate) => candidate.filename === `${download.filename}.sig`,
  ) ?? null;

export const getPlatformInstallers = (
  downloads: PlatformDownload[],
  platform: PlatformDownload["platform"],
): PlatformDownload[] => {
  // Older releases shipped two runtimes for the same package and architecture.
  const installers = new Map<string, PlatformDownload>();
  for (const download of downloads) {
    if (download.platform !== platform || isSignatureFile(download)) continue;
    const key = `${download.architecture}:${download.installerType ?? download.filename}`;
    if (!installers.has(key) || getDownloadRuntime(download) === "cef") {
      installers.set(key, download);
    }
  }
  return [...installers.values()].sort(
    (left, right) => getInstallerPriority(left) - getInstallerPriority(right),
  );
};

export const getReleaseUrl = (version: string): string =>
  `${GITHUB_REPO}/releases/tag/${/^\d/.test(version) ? `v${version}` : version}`;
