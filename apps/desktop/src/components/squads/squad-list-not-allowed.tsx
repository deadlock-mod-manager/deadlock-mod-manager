import { AlertAction } from "@deadlock-mods/ui/components/alert";
import {
  ArrowsLeftRightIcon,
  CheckIcon,
  CopyIcon,
  LockSimpleIcon,
  PlugsIcon,
} from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { InlineMessage } from "@/components/shared/inline-message";
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";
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
  const { copy, copied, failed, isPending } = useCopyToClipboard();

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
              icon={copied ? CheckIcon : CopyIcon}
              isLoading={isPending}
              onClick={() => copy(steamId)}>
              {copied
                ? t("squads.states.list.notAllowed.copied")
                : t("squads.states.list.notAllowed.copySteamId")}
            </AlertAction>
            {failed && (
              <InlineMessage
                className='basis-full text-xs'
                title={t("common.copyFailed")}
              />
            )}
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
