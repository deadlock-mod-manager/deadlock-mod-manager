import { AlertAction } from "@deadlock-mods/ui/components/alert";
import { toast } from "@deadlock-mods/ui/components/sonner";
import {
  ArrowsLeftRightIcon,
  CopyIcon,
  LockSimpleIcon,
  PlugsIcon,
} from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import logger from "@/lib/logger";
import { useChangeSyncServer } from "@/lib/squads/use-change-sync-server";
import { SquadConfirmDialog } from "./squad-confirm-dialog";
import { SquadsBanner } from "./squads-banner";
import { useSquadsSession } from "./squads-session-context";

/** Offers to copy the Steam ID, since the server does not accept the account. */
export const SquadListNotAllowed = ({ body }: { body: string }) => {
  const { t } = useTranslation();
  const { steamId } = useSquadsSession();
  const changeServer = useChangeSyncServer();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const copy = useMutation({
    mutationFn: (text: string) => writeText(text),
    meta: { skipGlobalErrorHandler: true },
    onSuccess: () => toast.success(t("squads.states.list.notAllowed.copied")),
    onError: (error) => {
      logger.withError(error).warn("Failed to copy the Steam ID");
    },
  });

  return (
    <>
      <SquadsBanner
        action={
          <>
            <AlertAction
              icon={ArrowsLeftRightIcon}
              isLoading={changeServer.isPending}
              onClick={() => setConfirmOpen(true)}>
              {t("squads.states.list.notAllowed.changeServer")}
            </AlertAction>
            <AlertAction
              icon={CopyIcon}
              isLoading={copy.isPending}
              onClick={() => copy.mutate(steamId)}>
              {t("squads.states.list.notAllowed.copySteamId")}
            </AlertAction>
          </>
        }
        body={body}
        icon={<LockSimpleIcon />}
        title={t("squads.states.list.notAllowed.title")}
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
