import { useMutation } from "@tanstack/react-query";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { useResetAfter } from "@/hooks/use-reset-after";
import logger from "@/lib/logger";

const COPIED_MS = 2000;

/**
 * Copies text and reports the result for the button that asked for it. `copied`
 * turns off again after a moment; `failed` stays until the next try.
 */
export const useCopyToClipboard = () => {
  const { mutate, reset, status, variables } = useMutation({
    mutationFn: (text: string) => writeText(text),
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).warn("Failed to copy to the clipboard");
    },
  });

  useResetAfter(status === "success", reset, COPIED_MS);

  return {
    copy: mutate,
    copied: status === "success",
    failed: status === "error",
    isPending: status === "pending",
    /** The text copied last, to tell several copy buttons apart. */
    source: variables,
  };
};
