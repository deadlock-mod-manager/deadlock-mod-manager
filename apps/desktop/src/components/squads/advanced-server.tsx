import { ArrowsLeftRightIcon, PlugsIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useChangeSyncServer } from "@/lib/squads/use-change-sync-server";
import { isDmmSquadsOrigin } from "@/lib/sync/dmm-squads-backend";
import { AdvancedButton } from "./advanced-button";
import { AdvancedRow } from "./advanced-row";
import { SquadConfirmDialog } from "./squad-confirm-dialog";
import { useSquadsSession } from "./squads-session-context";

export const AdvancedServer = () => {
  const { t } = useTranslation();
  const { serverOrigin } = useSquadsSession();
  const changeServer = useChangeSyncServer();
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <>
      <AdvancedRow
        control={
          <AdvancedButton
            disabled={changeServer.isPending}
            icon={ArrowsLeftRightIcon}
            id='squads-change-server'
            onClick={() => setConfirmOpen(true)}>
            {t("squads.settings.server.change")}
          </AdvancedButton>
        }
        description={
          isDmmSquadsOrigin(serverOrigin) ? (
            t("squads.settings.server.builtIn")
          ) : (
            <span className='break-all font-mono'>{serverOrigin}</span>
          )
        }
        title={t("squads.settings.server.title")}
      />
      <SquadConfirmDialog
        actionIcon={<ArrowsLeftRightIcon />}
        actionLabel={t("squads.advanced.changeServerAction")}
        description={t("squads.advanced.changeServerDescription")}
        icon={<PlugsIcon />}
        onConfirm={() => changeServer.mutate(null)}
        onOpenChange={setConfirmOpen}
        open={confirmOpen}
        title={t("squads.advanced.changeServerTitle")}
        tone='danger'
      />
    </>
  );
};
