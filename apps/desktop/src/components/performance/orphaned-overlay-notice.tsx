import { useRemovePerfConfig } from "@/hooks/performance/use-perf-mutations";
import { AlertAction } from "@deadlock-mods/ui/components/alert";
import { TrashIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { Notice } from "./notice";

/** Our lines are in gameinfo.gi but no config is chosen, e.g. after restoring a backup. */
export const OrphanedOverlayNotice = ({ name }: { name: string }) => {
  const { t } = useTranslation();
  const removeMutation = useRemovePerfConfig();
  return (
    <Notice
      action={
        <AlertAction
          icon={TrashIcon}
          isLoading={removeMutation.isPending}
          onClick={() => removeMutation.mutate({ entryPoint: "page" })}>
          {t("performance.activeStatus.removeOrphaned")}
        </AlertAction>
      }>
      {t("performance.activeStatus.orphaned", { name })}
    </Notice>
  );
};
