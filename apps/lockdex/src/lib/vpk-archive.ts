import { readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { RuntimeError } from "@deadlock-mods/common";
import type { Logger } from "@deadlock-mods/logging";
import { type VpkFingerprint, VpkParser } from "@deadlock-mods/vpk-parser";
import { fileExtension } from "@/lib/archive-paths";
import {
  EXTRACTION_TIMEOUT_MS,
  MAX_EXTRACTED_BYTES,
  MAX_EXTRACTED_FILES,
  MAX_VPK_DIRECTORY_BYTES,
  VPK_EXTENSION,
} from "@/lib/constants";
import { isDiskSpaceError, PermanentIngestionError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { archiveExtractorFactory } from "@/services/archive";
import { diskSpaceMonitor } from "@/services/disk-space-monitor";
import { sevenZipExtractor } from "@/services/extractors/7z-extractor";
import {
  ExtractionBudgetExceededError,
  ExtractionTimeLimitError,
} from "@/services/extractors/extraction-budget";
import { rarExtractor } from "@/services/extractors/rar-extractor";
import { zipExtractor } from "@/services/extractors/zip-extractor";
import { tempCleanupService } from "@/services/temp-cleanup";
import type { ArchiveVpk, ExtractedVpks } from "@/types/vpk-archive";

archiveExtractorFactory.registerExtractor(zipExtractor);
archiveExtractorFactory.registerExtractor(rarExtractor);
archiveExtractorFactory.registerExtractor(sevenZipExtractor);

export const ensureDiskSpace = async (bytes: number): Promise<void> => {
  if (await diskSpaceMonitor.hasSpaceForFile(bytes)) return;

  logger.warn("Low disk space, running emergency cleanup");
  await tempCleanupService.emergencyCleanup();
  if (!(await diskSpaceMonitor.hasSpaceForFile(bytes))) {
    throw new RuntimeError("Insufficient disk space even after cleanup");
  }
};

/** Extracts the archive's VPKs into a temporary directory that is deleted once `use` settles. */
export const withExtractedVpks = async <T>(
  archivePath: string,
  filename: string,
  use: (extracted: ExtractedVpks) => Promise<T>,
): Promise<T> => {
  const extractor = archiveExtractorFactory.getExtractor(filename);
  if (!extractor) {
    throw new PermanentIngestionError(
      `No extractor available for file: ${filename}`,
    );
  }

  const extraction = await extractor
    .extractToTempDir(archivePath, {
      fileExtensions: [VPK_EXTENSION],
      budget: { maxBytes: MAX_EXTRACTED_BYTES, maxFiles: MAX_EXTRACTED_FILES },
      timeoutMs: EXTRACTION_TIMEOUT_MS,
    })
    .catch((error: Error) => {
      if (
        isDiskSpaceError(error) ||
        error instanceof ExtractionTimeLimitError
      ) {
        throw error;
      }
      throw new PermanentIngestionError(
        error instanceof ExtractionBudgetExceededError
          ? error.reason
          : "Archive could not be extracted",
        error,
      );
    });

  try {
    const entries = await readdir(extraction.path, {
      recursive: true,
      withFileTypes: true,
    });
    return await use({
      // Only regular files: a symbolic link from the archive could point at any file on this machine
      vpks: entries
        .filter(
          (entry) =>
            entry.isFile() && fileExtension(entry.name) === VPK_EXTENSION,
        )
        .map((entry) => {
          const path = join(entry.parentPath, entry.name);
          return { path, sourcePath: relative(extraction.path, path) };
        }),
      errors: extraction.errors,
    });
  } finally {
    await extraction.cleanup();
  }
};

/**
 * Fingerprints a VPK the way GameBanana ingestion stores it, so fingerprints
 * from different sources compare. Returns null when the VPK cannot be read.
 */
export const fingerprintVpk = (
  { path, sourcePath }: ArchiveVpk,
  log: Logger,
): VpkFingerprint | null => {
  try {
    return VpkParser.parseFile(path, {
      includeMerkle: true,
      includeEntries: false,
      maxDirectoryBytes: MAX_VPK_DIRECTORY_BYTES,
    }).fingerprint;
  } catch (error) {
    // One broken VPK should not cost the rest of the archive
    log
      .withError(error)
      .withMetadata({ sourcePath })
      .warn("Skipping unreadable VPK");
    return null;
  }
};
