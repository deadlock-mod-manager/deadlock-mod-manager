import { type ErrorKind, isTauriError } from "@/types/tauri";

export function getLaunchErrorMessage<T>(
  error: T,
  translated: Partial<Record<ErrorKind["kind"], string>>,
  fallbackMessage: string,
): string {
  if (isTauriError(error)) {
    return translated[error.kind] ?? error.message;
  }

  return error instanceof Error ? error.message : fallbackMessage;
}
