import { Button } from "@deadlock-mods/ui/components/button";
import { useTranslation } from "react-i18next";
import { syncServerStatus } from "@/lib/sync/server-status";
import { useSyncServerInfo } from "@/lib/sync/use-sync-auth";

export const RecheckServerButton = ({
  serverOrigin,
}: {
  serverOrigin: string;
}) => {
  const { t } = useTranslation();
  const check = useSyncServerInfo(serverOrigin);
  const status = syncServerStatus(check);
  if (status === "checking" || status === "connected") return null;

  return (
    <Button
      disabled={check.isFetching}
      onClick={() => void check.refetch()}
      size='sm'
      variant='outline'>
      {t("squads.server.recheck")}
    </Button>
  );
};
