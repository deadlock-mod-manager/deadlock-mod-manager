import { toast } from "@deadlock-mods/ui/components/sonner";
import { CopyIcon, LockSimpleIcon } from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import logger from "@/lib/logger";
import { useChangeSyncServer } from "@/lib/squads/use-change-sync-server";
import { ChangeServerDialog } from "./change-server-dialog";
import { SquadsBanner } from "./squads-banner";
import { SquadsStateButton } from "./squads-state-button";

type SquadListNotAllowedProps = {
  body: string;
  steamId?: string;
};

export const SquadListNotAllowed = ({
  body,
  steamId,
}: SquadListNotAllowedProps) => {
  const { t } = useTranslation();
  const changeServer = useChangeSyncServer();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const copy = useMutation({
    mutationFn: (text: string) => writeText(text),
    meta: { skipGlobalErrorHandler: true },
    onSuccess: () =>
      toast.success(t("squads.redesign.f.list.notAllowed.copied")),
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
              {t("squads.redesign.f.list.notAllowed.changeServer")}
            </SquadsStateButton>
            {steamId && (
              <SquadsStateButton
                icon={<CopyIcon />}
                onClick={() => copy.mutate(steamId)}
                variant='outline'>
                {t("squads.redesign.f.list.notAllowed.copySteamId")}
              </SquadsStateButton>
            )}
          </>
        }
        body={body}
        icon={<LockSimpleIcon />}
        title={t("squads.redesign.f.list.notAllowed.title")}
      />
      <ChangeServerDialog
        onConfirm={() => changeServer.mutate(null)}
        onOpenChange={setConfirmOpen}
        open={confirmOpen}
      />
    </>
  );
};
