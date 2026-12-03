import { Button } from "@deadlock-mods/ui/components/button";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ConfirmSquadActionDialog } from "@/components/squads/confirm-squad-action-dialog";
import { useExperimentalFeature } from "@/hooks/use-experimental-feature";
import { useChangeSyncServer } from "@/lib/squads/use-change-sync-server";
import { usePersistedStore } from "@/lib/store";
import {
  dmmSquadsOrigin,
  isDmmSquadsOrigin,
} from "@/lib/sync/dmm-squads-backend";

/** Whether friends' skins reach the game, and the step that is missing if not. */
export const FriendsSquadsStatus = ({
  onNavigate,
}: {
  onNavigate: () => void;
}) => {
  const { t } = useTranslation();
  const squadsOn = useExperimentalFeature("squads");
  const serverOrigin = usePersistedStore((state) => state.syncServerUrl);
  const change = useChangeSyncServer();
  const [confirming, setConfirming] = useState(false);
  const switchToDmm = () =>
    change.mutate(dmmSquadsOrigin(), {
      onError: () => toast.error(t("friends.errors.unavailable")),
    });

  if (!squadsOn) {
    return (
      <p className='text-muted-foreground text-xs'>
        {t("friends.squads.experimentalOff")}
      </p>
    );
  }

  if (!isDmmSquadsOrigin(serverOrigin)) {
    return (
      <div className='flex flex-col items-start gap-2'>
        <p className='text-muted-foreground text-xs'>
          {serverOrigin === null
            ? t("friends.squads.notUsed")
            : t("friends.squads.otherServer")}
        </p>
        <Button
          disabled={change.isPending}
          onClick={() =>
            serverOrigin === null ? switchToDmm() : setConfirming(true)
          }
          size='sm'>
          {t("friends.squads.use")}
        </Button>
        <ConfirmSquadActionDialog
          actionLabel={t("friends.squads.use")}
          description={t("squads.advanced.changeServerDescription")}
          onConfirm={switchToDmm}
          onOpenChange={setConfirming}
          open={confirming}
          title={t("friends.squads.switchTitle")}
        />
      </div>
    );
  }

  return (
    <div className='flex flex-col items-start gap-1'>
      <p className='text-muted-foreground text-xs'>
        {t("friends.squads.howItWorks")}
      </p>
      <Button asChild className='h-auto p-0 text-xs' variant='link'>
        <Link onClick={onNavigate} to='/squads'>
          {t("friends.squads.open")}
        </Link>
      </Button>
    </div>
  );
};
