import { Button } from "@deadlock-mods/ui/components/button";
import { ArrowRight } from "@deadlock-mods/ui/icons";
import { ArrowsLeftRightIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { InlineMessage } from "@/components/shared/inline-message";
import { SquadConfirmDialog } from "@/components/squads/squad-confirm-dialog";
import { useExperimentalFeature } from "@/hooks/use-experimental-feature";
import { StatusCallout } from "./status-callout";
import { useChangeSyncServer } from "@/lib/squads/use-change-sync-server";
import { usePersistedStore } from "@/lib/store";
import {
  dmmSquadsOrigin,
  isDmmSquadsOrigin,
} from "@/lib/sync/dmm-squads-backend";
import { syncServerHost } from "@/lib/sync/server-url";

/** Whether friends' skins reach the game, and the step that is missing if not. */
export const FriendsSquadsStatus = ({
  onNavigate,
}: {
  onNavigate: () => void;
}) => {
  const { t } = useTranslation();
  const squadsOn = useExperimentalFeature("squads");
  const serverOrigin = usePersistedStore((state) => state.syncServerUrl);
  const change = useChangeSyncServer({ showsError: true });
  const [confirming, setConfirming] = useState(false);
  const switchToDmm = () => change.mutate(dmmSquadsOrigin());

  if (!squadsOn) {
    return (
      <StatusCallout>
        <p>{t("friends.squads.experimentalOff")}</p>
      </StatusCallout>
    );
  }

  if (!isDmmSquadsOrigin(serverOrigin)) {
    return (
      <StatusCallout>
        <p>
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
        {change.isError && (
          <InlineMessage
            className='text-xs'
            title={t("friends.errors.unavailable")}
          />
        )}
        {serverOrigin !== null && (
          <SquadConfirmDialog
            actionLabel={t("friends.squads.switchAction")}
            description={t("friends.squads.switchDescription", {
              host: syncServerHost(serverOrigin) ?? serverOrigin,
            })}
            icon={<ArrowsLeftRightIcon />}
            onConfirm={switchToDmm}
            onOpenChange={setConfirming}
            open={confirming}
            title={t("friends.squads.switchTitle")}
          />
        )}
      </StatusCallout>
    );
  }

  return (
    <StatusCallout>
      <p>{t("friends.squads.howItWorks")}</p>
      <Button
        asChild
        className='h-auto gap-1 p-0 font-semibold text-xs'
        variant='link'>
        <Link onClick={onNavigate} to='/squads'>
          {t("friends.squads.open")}
          <ArrowRight aria-hidden className='size-3.5' />
        </Link>
      </Button>
    </StatusCallout>
  );
};
