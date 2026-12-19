import { Button } from "@deadlock-mods/ui/components/button";
import { ArrowClockwiseIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { useRecheckSyncServer } from "@/lib/squads/use-squads";
import { cn } from "@/lib/utils";
import { useSquadsSession } from "./squads-session-context";

export const RecheckServerButton = () => {
  const { t } = useTranslation();
  const { serverOrigin } = useSquadsSession();
  const recheck = useRecheckSyncServer(serverOrigin);
  const label = t("squads.server.recheck");

  return (
    <Button
      aria-label={label}
      className='-mx-0.5 size-5 text-foreground'
      disabled={recheck.isPending}
      onClick={() => recheck.mutate()}
      size='icon'
      title={label}
      variant='ghost'>
      <ArrowClockwiseIcon className={cn(recheck.isPending && "animate-spin")} />
    </Button>
  );
};
