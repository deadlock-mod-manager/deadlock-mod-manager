import { version } from "../version";
import { env } from "./env";

export const SENTRY_OPTIONS = {
  dsn: env.SENTRY_DSN,
  environment: env.NODE_ENV,
  tracesSampleRate: 0.01,
  release: `lockdex@${version}`,
};

export const MAX_FILE_SIZE = 256 * 1024 * 1024;
// The parser buffers a VPK's whole directory tree, and the untrusted file declares its length
export const MAX_VPK_DIRECTORY_BYTES = 16 * 1024 * 1024;
export const VPK_EXTENSION = ".vpk";
export const MAX_EXTRACTED_BYTES = 4 * 1024 * 1024 * 1024;
export const MAX_EXTRACTED_FILES = 1000;
export const EXTRACTION_TIMEOUT_MS = 5 * 60 * 1000;
// BullMQ re-runs a job once after its worker dies; a file whose scan takes Lockdex down or runs out of time this often is given up on
export const MAX_INTERRUPTED_ARTIFACT_CHECKS = 2;
// Longer than any live scan (extraction plus fingerprinting), so only a scan with no owner left is retired
export const INTERRUPTED_ARTIFACT_GRACE_MS = 2 * EXTRACTION_TIMEOUT_MS;
