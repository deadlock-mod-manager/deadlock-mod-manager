export const SOURCE_DIRECTORY_CHECK_JOB = "check-source-directory-entry";
export const SOURCE_DIRECTORY_UNHEALTHY_AFTER_MS = 24 * 60 * 60 * 1000;
export const SOURCE_DIRECTORY_REPORT_THRESHOLD = 3;
export const SOURCE_DIRECTORY_LIST_CACHE_KEY = "source-directory:list";
// Each distinct file is a database row and a Lockdex download for the re-upload check
export const SOURCE_DIRECTORY_MAX_ARTIFACTS = 2_000;
// Lockdex downloads at most each file's declared size, so this bounds one source's re-upload check
export const SOURCE_DIRECTORY_MAX_ARTIFACT_BYTES = 50 * 1024 ** 3;
