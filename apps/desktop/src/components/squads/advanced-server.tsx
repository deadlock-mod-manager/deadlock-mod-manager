import { ArrowsLeftRightIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useChangeSyncServer } from "@/lib/squads/use-change-sync-server";
import { isDmmSquadsOrigin } from "@/lib/sync/dmm-squads-backend";
import { AdvancedButton } from "./advanced-button";
import { AdvancedRow } from "./advanced-row";
import { ChangeServerDialog } from "./change-server-dialog";

export const AdvancedServer = ({ serverOrigin }: { serverOrigin: string }) => {
  const { t } = useTranslation();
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
            {t("squads.redesign.c.server.change")}
          </AdvancedButton>
        }
        description={
          isDmmSquadsOrigin(serverOrigin) ? (
            t("squads.redesign.c.server.builtIn")
          ) : (
            <span className='break-all font-mono'>{serverOrigin}</span>
          )
        }
        title={t("squads.redesign.c.server.title")}
      />
      <ChangeServerDialog
        onConfirm={() => changeServer.mutate(null)}
        onOpenChange={setConfirmOpen}
        open={confirmOpen}
      />
    </>
  );
};
