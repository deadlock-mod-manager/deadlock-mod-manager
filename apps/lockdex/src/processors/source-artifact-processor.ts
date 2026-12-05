import { RuntimeError } from "@deadlock-mods/common";
import {
  type CachedVPK,
  db,
  SourceDirectoryRepository,
  VpkRepository,
} from "@deadlock-mods/database";
import type { Logger } from "@deadlock-mods/logging";
import { BaseProcessor } from "@deadlock-mods/queue";
import { fileExtension } from "@/lib/archive-paths";
import {
  MAX_FILE_SIZE,
  MAX_INTERRUPTED_ARTIFACT_CHECKS,
  VPK_EXTENSION,
} from "@/lib/constants";
import { isDiskSpaceError, PermanentIngestionError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { processingSlots } from "@/lib/processing-slots";
import { sourceArtifactOpener } from "@/lib/source-artifact-opener";
import {
  ensureDiskSpace,
  fingerprintVpk,
  withExtractedVpks,
} from "@/lib/vpk-archive";
import { downloadService } from "@/services/download";
import { ExtractionTimeLimitError } from "@/services/extractors/extraction-budget";
import { tempCleanupService } from "@/services/temp-cleanup";
import type { SourceArtifactJobData } from "@/types/jobs";
import type { ArchiveVpk } from "@/types/vpk-archive";

const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;

interface GameBananaMatch {
  submissionType: string;
  submissionId: string;
  vpkPath: string;
  matchedBy: "sha256" | "contentSig";
}

interface ScanSummary {
  vpks: number;
  unreadable: number;
  match: GameBananaMatch | null;
}

const andMoreVpks = (count: number) =>
  count > 1 ? ` and ${count - 1} more VPKs` : "";

const gameBananaIdentity = (vpk: CachedVPK | null) =>
  vpk?.provider === "gamebanana" && vpk.submissionType && vpk.submissionId
    ? { submissionType: vpk.submissionType, submissionId: vpk.submissionId }
    : null;

/**
 * Downloads a source directory artifact once and compares its VPKs with the
 * GameBanana fingerprints in `vpk`. Source VPKs are never written there.
 */
class SourceArtifactProcessor extends BaseProcessor<SourceArtifactJobData> {
  private static instance: SourceArtifactProcessor | null = null;
  private readonly vpkRepository = new VpkRepository(db);
  private readonly directoryRepository = new SourceDirectoryRepository(db);

  private constructor() {
    super(logger);
  }

  static getInstance(): SourceArtifactProcessor {
    if (!SourceArtifactProcessor.instance) {
      SourceArtifactProcessor.instance = new SourceArtifactProcessor();
    }
    return SourceArtifactProcessor.instance;
  }

  async process(jobData: SourceArtifactJobData) {
    const artifact = await this.directoryRepository.findArtifactById(
      jobData.artifactId,
    );
    if (
      !artifact ||
      artifact.checkedAt ||
      artifact.interruptedChecks >= MAX_INTERRUPTED_ARTIFACT_CHECKS
    ) {
      return this.handleSuccess({ skipped: true });
    }
    const log = this.logger.child().withContext({
      artifactId: artifact.id,
      entryId: artifact.entryId,
      listingId: artifact.listingId,
      sha256: artifact.sha256,
    });

    let scanCompleted = false;
    try {
      // The directory budgets a source by its declared sizes, so a file may not download past its own
      const maxFileSize = Math.min(
        MAX_FILE_SIZE,
        artifact.sizeBytes ?? MAX_FILE_SIZE,
      );
      await ensureDiskSpace(maxFileSize);
      const download = await downloadService.downloadFile(artifact.url, {
        filename: artifact.filename,
        maxFileSize,
        timeout: DOWNLOAD_TIMEOUT_MS,
        retryAttempts: 1,
        open: sourceArtifactOpener(artifact.downloadKind),
        sha256: artifact.sha256,
      });
      let summary: ScanSummary;
      try {
        summary = await processingSlots.run(async () => {
          // Counted from here: the scan is the phase that can take the process down
          await this.directoryRepository.beginArtifactCheck(artifact.id);
          try {
            const scanned = await this.scan(
              download.filePath,
              artifact.filename,
              log,
            );
            scanCompleted = true;
            return scanned;
          } catch (error) {
            // A scan that runs out of time stays counted, so one that always does is retired
            if (!(error instanceof ExtractionTimeLimitError)) {
              await this.directoryRepository.releaseArtifactCheck(artifact.id);
            }
            throw error;
          }
        });
      } finally {
        await download.cleanup();
      }

      const { recorded, hidden } =
        await this.directoryRepository.recordArtifactCheck(artifact, {
          checkError: null,
          match: summary.match,
        });
      if (!recorded) {
        await this.directoryRepository.releaseArtifactCheck(artifact.id);
        log.info(
          "Source artifact changed during its check, discarding the result",
        );
        return this.handleSuccess({ ...summary, discarded: true });
      }

      log
        .withMetadata({ ...summary, hidden })
        .info(
          summary.match
            ? "Source artifact matches a GameBanana VPK"
            : "Checked source artifact",
        );
      return this.handleSuccess({ ...summary, hidden });
    } catch (error) {
      if (error instanceof Error && isDiskSpaceError(error)) {
        await tempCleanupService.emergencyCleanup().catch((cleanupError) => {
          log.withError(cleanupError).error("Emergency cleanup failed");
        });
      }
      if (error instanceof PermanentIngestionError) {
        await this.directoryRepository.recordArtifactCheck(artifact, {
          checkError: error.message,
          match: null,
        });
        log.withError(error).warn("Source artifact cannot be checked");
        return this.handleError(error, { retryable: false });
      }
      if (scanCompleted) {
        await this.directoryRepository.releaseArtifactCheck(artifact.id);
      }
      await this.directoryRepository.deferArtifactCheck(artifact.id);
      log.withError(error).error("Source artifact check failed");
      return this.handleError(
        error instanceof Error ? error : new RuntimeError(String(error)),
      );
    }
  }

  private async scan(
    filePath: string,
    filename: string,
    log: Logger,
  ): Promise<ScanSummary> {
    if (fileExtension(filename) === VPK_EXTENSION) {
      return this.findMatch([{ path: filePath, sourcePath: filename }], log);
    }
    return withExtractedVpks(filePath, filename, async ({ vpks, errors }) => {
      const summary = await this.findMatch(vpks, log);
      const [failed] = errors;
      if (summary.match || !failed) return summary;
      // Disk space errors throw instead of landing here, so what remains is the archive's own fault
      throw new PermanentIngestionError(
        `Could not extract ${failed.file}${andMoreVpks(errors.length)}: ${failed.error}`,
      );
    });
  }

  private async findMatch(
    vpks: ArchiveVpk[],
    log: Logger,
  ): Promise<ScanSummary> {
    const summary: ScanSummary = {
      vpks: vpks.length,
      unreadable: 0,
      match: null,
    };
    let firstUnreadable: string | undefined;
    for (const vpk of vpks) {
      const fingerprint = fingerprintVpk(vpk, log);
      if (!fingerprint) {
        summary.unreadable++;
        firstUnreadable ??= vpk.sourcePath;
        continue;
      }

      const bySha = gameBananaIdentity(
        await this.vpkRepository.findBySha256(fingerprint.sha256),
      );
      if (bySha) {
        summary.match = {
          ...bySha,
          vpkPath: vpk.sourcePath,
          matchedBy: "sha256",
        };
        return summary;
      }
      const sameContent = await this.vpkRepository.findByContentSignature(
        fingerprint.contentSignature,
      );
      const byContent = sameContent.map(gameBananaIdentity).find(Boolean);
      if (byContent) {
        summary.match = {
          ...byContent,
          vpkPath: vpk.sourcePath,
          matchedBy: "contentSig",
        };
        return summary;
      }
    }
    // An unreadable VPK may be the reupload, so the artifact cannot be called clean
    if (firstUnreadable) {
      throw new PermanentIngestionError(
        `Could not read ${firstUnreadable}${andMoreVpks(summary.unreadable)} as a VPK`,
      );
    }
    return summary;
  }
}

export const sourceArtifactProcessor = SourceArtifactProcessor.getInstance();
