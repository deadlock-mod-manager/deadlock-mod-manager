import { useTranslation } from "react-i18next";
import { InlineMessage } from "@/components/shared/inline-message";
import { describeApplyError } from "./describe-apply-error";

export const CrosshairApplyError = ({
  error,
  className,
}: {
  error: Error;
  className?: string;
}) => {
  const { t } = useTranslation();
  return (
    <InlineMessage className={className} {...describeApplyError(error, t)} />
  );
};
