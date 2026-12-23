import { useTranslation } from "react-i18next";
import { InlineMessage } from "@/components/shared/inline-message";
import { getErrorMessage } from "@/lib/errors";
import { isGameRunningError } from "@/lib/game-guard";

export const CrosshairApplyError = ({
  error,
  className,
}: {
  error: Error;
  className?: string;
}) => {
  const { t } = useTranslation();
  return isGameRunningError(error) ? (
    <InlineMessage
      className={className}
      title={t("crosshairs.stopGameBeforeChange")}
    />
  ) : (
    <InlineMessage
      className={className}
      description={getErrorMessage(error)}
      title={t("crosshairs.form.applyError")}
    />
  );
};
