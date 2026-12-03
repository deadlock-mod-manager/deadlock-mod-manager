import { Button } from "@deadlock-mods/ui/components/button";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useChangeSyncServer } from "@/lib/squads/use-change-sync-server";
import { useSquadsSignOut } from "@/lib/squads/use-squads";
import { isDmmSquadsOrigin } from "@/lib/sync/dmm-squads-backend";
import { syncServerHost } from "@/lib/sync/server-url";
import { ConfirmSquadActionDialog } from "./confirm-squad-action-dialog";

type AdvancedServerProps = {
  serverOrigin: string;
  signedIn: boolean;
};

const SERVER_KNOWS = [
  "steamId",
  "name",
  "skins",
  "mains",
  "activity",
  "squads",
  "picks",
  "invitations",
  "visibility",
] as const;

export const AdvancedServer = ({
  serverOrigin,
  signedIn,
}: AdvancedServerProps) => {
  const { t } = useTranslation();
  const signOut = useSquadsSignOut();
  const changeServer = useChangeSyncServer();
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <>
      <div className='flex flex-col gap-3'>
        <div className='space-y-1'>
          <p className='font-bold text-sm'>{t("squads.advanced.server")}</p>
          <p className='break-all font-mono text-muted-foreground text-sm'>
            {serverOrigin}
          </p>
        </div>
        <div className='w-fit max-w-full space-y-1 rounded-md border border-border/50 px-4 py-3'>
          <p className='font-semibold text-sm'>
            {t("squads.advanced.serverKnows", {
              host: new URL(serverOrigin).host,
            })}
          </p>
          <ul className='list-disc space-y-1 pl-5 text-muted-foreground text-sm'>
            {SERVER_KNOWS.map((item) => (
              <li key={item}>{t(`squads.advanced.known.${item}`)}</li>
            ))}
          </ul>
        </div>
      </div>
      <div className='flex flex-wrap justify-end gap-2'>
        {signedIn && !isDmmSquadsOrigin(serverOrigin) && (
          <Button
            id='squads-sign-out'
            onClick={() => void signOut(serverOrigin)}
            size='sm'
            variant='destructiveOutline'>
            {t("squads.account.signOut")}
          </Button>
        )}
        <Button
          disabled={changeServer.isPending}
          id='squads-change-server'
          onClick={() => setConfirmOpen(true)}
          size='sm'
          variant='outline'>
          {t("squads.advanced.changeServer")}
        </Button>
        <ConfirmSquadActionDialog
          actionLabel={t("squads.advanced.changeServerAction")}
          description={t("squads.advanced.changeServerDescription")}
          onConfirm={() => changeServer.mutate(null)}
          onOpenChange={setConfirmOpen}
          open={confirmOpen}
          title={t("squads.advanced.changeServerTitle", {
            host: syncServerHost(serverOrigin) ?? serverOrigin,
          })}
        />
      </div>
    </>
  );
};
