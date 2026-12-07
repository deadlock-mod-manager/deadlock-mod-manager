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
import { SquadsStateButton } from "./squads-state-button";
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
        actions={
          <>
            <SquadsStateButton
              disabled={changeServer.isPending}
              onClick={() => setConfirmOpen(true)}
              variant='outline'>
              {t("squads.states.list.notAllowed.changeServer")}
            </SquadsStateButton>
            <SquadsStateButton
              icon={<CopyIcon />}
              onClick={() => copy.mutate(steamId)}
              variant='outline'>
              {t("squads.states.list.notAllowed.copySteamId")}
            </SquadsStateButton>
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
