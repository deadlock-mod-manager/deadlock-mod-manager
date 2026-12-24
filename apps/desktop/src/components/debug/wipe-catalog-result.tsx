import type { MutationStatus } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { InlineMessage } from "@/components/shared/inline-message";

/** How the last wipe ended, shown below the button that started it. */
export const WipeCatalogResult = ({ status }: { status: MutationStatus }) => {
  const { t } = useTranslation();

  if (status === "success")
    return <InlineMessage title={t("debug.catalogWiped")} tone='note' />;
  if (status === "error")
    return <InlineMessage title={t("debug.wipeCatalogFailed")} />;
  return null;
};
