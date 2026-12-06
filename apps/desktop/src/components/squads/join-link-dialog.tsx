import { Button } from "@deadlock-mods/ui/components/button";
import { ArrowRightIcon, LinkIcon, WarningIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { setPendingJoin, usePendingJoin } from "@/lib/squads/pending-join";
import { useChangeSyncServer } from "@/lib/squads/use-change-sync-server";
import { usePersistedStore } from "@/lib/store";
import { isDmmSquadsOrigin } from "@/lib/sync/dmm-squads-backend";
import { syncServerHost } from "@/lib/sync/server-url";
import {
  PROMPT_GHOST_BUTTON,
  PROMPT_PRIMARY_BUTTON,
} from "./prompt-button-classes";
import { SquadPromptDialog } from "./squad-prompt-dialog";

/** Asks before an invite opened from outside the app makes it contact that invite's server. */
export const JoinLinkDialog = () => {
  const { t } = useTranslation();
  const pending = usePendingJoin((state) => state.pending);
  const current = usePersistedStore((state) => state.syncServerUrl);
  const changeServer = useChangeSyncServer();

  const host = pending === null ? null : syncServerHost(pending.origin);
  if (pending === null || pending.confirmed || host === null) return null;
  const leaving = current !== null && current !== pending.origin;
  const leavingNotice = !leaving
    ? null
    : isDmmSquadsOrigin(current)
      ? t("squads.redesign.f.joinLink.leavingBuiltIn")
      : t("squads.redesign.f.joinLink.leavingOwn", {
          host: syncServerHost(current),
        });
  const cancel = () => {
    if (!changeServer.isPending) setPendingJoin(null);
  };

  return (
    <SquadPromptDialog
      description={t("squads.redesign.f.joinLink.description")}
      footer={
        <>
          <Button
            className={PROMPT_GHOST_BUTTON}
            disabled={changeServer.isPending}
            onClick={cancel}
            variant='ghost'>
            {t("squads.redesign.f.joinLink.cancel")}
          </Button>
          <Button
            className={PROMPT_PRIMARY_BUTTON}
            disabled={changeServer.isPending}
            icon={<ArrowRightIcon />}
            onClick={() =>
              changeServer.mutate(pending.origin, {
                onSuccess: () =>
                  setPendingJoin({ ...pending, confirmed: true }),
              })
            }>
            {t(
              leaving
                ? "squads.redesign.f.joinLink.changeAndJoin"
                : "squads.redesign.f.joinLink.join",
            )}
          </Button>
        </>
      }
      icon={<LinkIcon />}
      onOpenChange={(open) => {
        if (!open) cancel();
      }}
      open
      title={t("squads.redesign.f.joinLink.title", { host })}>
      {leavingNotice && (
        <p className='flex items-start gap-2.5 rounded-[10px] bg-[#E3B35A]/[0.063] px-3 py-2.5 text-[#E8D3A8] text-xs leading-[1.45]'>
          <WarningIcon
            aria-hidden
            className='size-[15px] shrink-0 text-[#E3B35A]'
          />
          {leavingNotice}
        </p>
      )}
    </SquadPromptDialog>
  );
};
