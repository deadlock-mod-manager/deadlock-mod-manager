import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@deadlock-mods/ui/components/alert-dialog";
import { useTranslation } from "react-i18next";
import { setPendingJoin, usePendingJoin } from "@/lib/squads/pending-join";
import { useChangeSyncServer } from "@/lib/squads/use-change-sync-server";
import { usePersistedStore } from "@/lib/store";
import { syncServerHost } from "@/lib/sync/server-url";

/** Asks before an invite opened from outside the app makes it contact that invite's server. */
export const JoinLinkDialog = () => {
  const { t } = useTranslation();
  const pending = usePendingJoin((state) => state.pending);
  const current = usePersistedStore((state) => state.syncServerUrl);
  const changeServer = useChangeSyncServer();

  const host = pending === null ? null : syncServerHost(pending.origin);
  if (pending === null || pending.confirmed || host === null) return null;
  const leaving =
    current !== null && current !== pending.origin
      ? syncServerHost(current)
      : null;

  return (
    <AlertDialog
      onOpenChange={(open) => {
        if (!open && !changeServer.isPending) setPendingJoin(null);
      }}
      open>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t("squads.joinLink.title", { host })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t("squads.joinLink.description", { host })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {leaving && (
          <p className='text-sm'>
            {t("squads.joinLink.leaving", { host: leaving })}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={changeServer.isPending}>
            {t("squads.joinLink.cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={changeServer.isPending}
            onClick={(event) => {
              event.preventDefault();
              changeServer.mutate(pending.origin, {
                onSuccess: () =>
                  setPendingJoin({ ...pending, confirmed: true }),
              });
            }}>
            {t("squads.joinLink.continue")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
