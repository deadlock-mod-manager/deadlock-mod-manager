import { Button } from "@deadlock-mods/ui/components/button";
import { ArrowClockwiseIcon } from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { squadsKey } from "@/lib/squads/use-squads";
import { cn } from "@/lib/utils";
import { useSyncServerInfo } from "@/lib/sync/use-sync-auth";
import { useSquadsSession } from "./squads-session-context";

export const RecheckServerButton = () => {
  const { t } = useTranslation();
  const { serverOrigin } = useSquadsSession();
  const queryClient = useQueryClient();
  const check = useSyncServerInfo(serverOrigin);
  const label = t("squads.server.recheck");

  return (
    <Button
      aria-label={label}
      className='-mx-0.5 size-5 text-foreground'
      disabled={check.isFetching}
      onClick={() => {
        void check.refetch();
        void queryClient.invalidateQueries({
          queryKey: squadsKey(serverOrigin),
        });
      }}
      size='icon'
      title={label}
      variant='ghost'>
      <ArrowClockwiseIcon className={cn(check.isFetching && "animate-spin")} />
    </Button>
  );
};
