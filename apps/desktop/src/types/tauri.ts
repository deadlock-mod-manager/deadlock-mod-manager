export type ErrorKind = {
  kind:
    | "io"
    | "readOnlyFile"
    | "makeWritableFailed"
    | "utf8"
    | "steamNotFound"
    | "gameNotFound"
    | "gamePathNotSet"
    | "appHandleNotInitialized"
    | "gameConfigParse"
    | "gameLocalizationInvalid"
    | "modAlreadyInstalled"
    | "modFileNotFound"
    | "registry"
    | "keyValues"
    | "rar"
    | "zip"
    | "modInvalid"
    | "modelConflict"
    | "duplicateVpkOwnership"
    | "unknown"
    | "gameRunning"
    | "gameNotRunning"
    | "gameStopFailed"
    | "gameLaunchFailed"
    | "launchFromWrapper"
    | "crossOverNotFound"
    | "modDataReviewRequired"
    | "missingEnabledModFiles"
    | "failedToOpenFolder"
    | "modExtractionFailed"
    | "invalidInput"
    | "unauthorizedPath"
    | "networkError"
    | "tauri"
    | "backupCreationFailed"
    | "backupRestoreFailed"
    | "backupNotFound"
    | "downloadFailed"
    | "downloadCancelled"
    | "downloadInstalling"
    | "downloadPaused"
    | "launchCancelled"
    | "providerCancelled"
    | "providerSubmissionUnavailable"
    | "fileWriteFailed"
    | "autoexecReadFailed"
    | "autoexecWriteFailed"
    | "crosshairConfigResetFailed"
    | "rollbackFailed"
    | "backgroundTaskFailed"
    | "serverPicker"
    | "vpkInUse";
  message: string;
  serverPickerKind?: string;
  affectedMods?: { id: string; name: string }[];
  conflictingMods?: string[];
  path?: string;
  profileFolder?: string;
};

export function isTauriError(
  error: object | null | unknown,
): error is ErrorKind {
  return (
    error !== null &&
    typeof error === "object" &&
    "kind" in error &&
    "message" in error
  );
}
