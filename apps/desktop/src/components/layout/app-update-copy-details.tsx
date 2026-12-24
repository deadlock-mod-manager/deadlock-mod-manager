import { toast } from "@deadlock-mods/ui/components/sonner";
import { useMutation } from "@tanstack/react-query";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { useTranslation } from "react-i18next";
import type { AppUpdateError } from "@/lib/app-updates";
import { createLogger } from "@/lib/logger";

const logger = createLogger("app-update-notifications");

/** A toast's second button. Sonner's own would close the toast on click. */
export const AppUpdateCopyDetails = ({
  failure,
}: {
  failure: AppUpdateError;
}) => {
  const { t } = useTranslation();
  const copy = useMutation({
    mutationFn: () =>
      writeText(
        JSON.stringify(
          {
            phase: failure.phase,
            ...failure.context,
            message: failure.reason,
          },
          null,
          2,
        ),
      ),
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).warn("Failed to copy app update diagnostics");
      toast.error(t("update.copyDetailsFailed"));
    },
  });

  return (
    <button data-button data-cancel onClick={() => copy.mutate()} type='button'>
      {t(copy.isSuccess ? "update.detailsCopied" : "update.copyDetails")}
    </button>
  );
};
