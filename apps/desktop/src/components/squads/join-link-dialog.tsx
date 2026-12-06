import { ArrowRightIcon, LinkIcon, WarningIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { setPendingJoin, usePendingJoin } from "@/lib/squads/pending-join";
import { useChangeSyncServer } from "@/lib/squads/use-change-sync-server";
import { usePersistedStore } from "@/lib/store";
import { isDmmSquadsOrigin } from "@/lib/sync/dmm-squads-backend";
import { syncServerHost } from "@/lib/sync/server-url";
import { SquadDialogActions } from "./squad-dialog-actions";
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
      ? t("squads.states.joinLink.leavingBuiltIn")
      : t("squads.states.joinLink.leavingOwn", {
          host: syncServerHost(current),
        });
  const cancel = () => {
    if (!changeServer.isPending) setPendingJoin(null);
  };

  return (
    <SquadPromptDialog
      description={t("squads.states.joinLink.description")}
      footer={
        <SquadDialogActions
          actionDisabled={changeServer.isPending}
          actionIcon={<ArrowRightIcon />}
          actionLabel={t(
            leaving
              ? "squads.states.joinLink.changeAndJoin"
              : "squads.states.joinLink.join",
          )}
          cancelDisabled={changeServer.isPending}
          cancelLabel={t("squads.states.joinLink.cancel")}
          onAction={() =>
            changeServer.mutate(pending.origin, {
              onSuccess: () => setPendingJoin({ ...pending, confirmed: true }),
            })
          }
          onCancel={cancel}
        />
      }
      icon={<LinkIcon />}
      onOpenChange={(open) => {
        if (!open) cancel();
      }}
      open
      title={t("squads.states.joinLink.title", { host })}>
      {leavingNotice && (
        <p className='flex items-start gap-2.5 rounded-[10px] bg-[rgb(var(--squad-warning)/0.063)] px-3 py-2.5 text-[#E8D3A8] text-xs leading-[1.45]'>
          <WarningIcon
            aria-hidden
            className='size-[15px] shrink-0 text-[rgb(var(--squad-warning))]'
          />
          {leavingNotice}
        </p>
      )}
    </SquadPromptDialog>
  );
};
