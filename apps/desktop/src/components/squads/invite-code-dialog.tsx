import type { SquadInvite } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { LinkIcon, UserPlusIcon } from "@phosphor-icons/react";
import { useMutation } from "@tanstack/react-query";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { useTranslation } from "react-i18next";
import { createLogger } from "@/lib/logger";
import { formatSquadDate } from "./format-squad-date";
import { InviteShareField } from "./invite-share-field";
import { squadButtonVariants } from "./squad-button-variants";
import { SQUAD_FIELD_NOTICE } from "./squad-dialog-field-classes";
import { SquadPromptDialog } from "./squad-prompt-dialog";

const logger = createLogger("squads");

type InviteCodeDialogProps = {
  /** Closed while null; the code is shown only here and never stored. */
  invite: SquadInvite | null;
  squadName: string;
  onOpenChange: (open: boolean) => void;
  /** Shows "Invite Steam friends" when the squad can send in-app invitations. */
  onInviteSteamFriends?: () => void;
};

export const InviteCodeDialog = ({
  invite,
  squadName,
  onOpenChange,
  onInviteSteamFriends,
}: InviteCodeDialogProps) => {
  const { t, i18n } = useTranslation();
  const copy = useMutation({
    mutationFn: (text: string) => writeText(text),
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).warn("Failed to copy the invite code");
    },
  });

  const isCopied = (text: string) => copy.isSuccess && copy.variables === text;

  return (
    <SquadPromptDialog
      description={
        invite
          ? t(
              invite.link
                ? "squads.ownServer.invite.linkDescription"
                : "squads.ownServer.invite.codeDescription",
              { date: formatSquadDate(invite.expiresAt, i18n.language) },
            )
          : ""
      }
      footer={
        <>
          {onInviteSteamFriends && (
            <Button
              className={squadButtonVariants({
                size: "prompt",
                variant: "outline",
              })}
              icon={<UserPlusIcon className='size-4' />}
              onClick={onInviteSteamFriends}
              variant='outline'>
              {t("squads.inviteFriends.button")}
            </Button>
          )}
          <Button
            className={squadButtonVariants({
              size: "prompt",
              variant: "primary",
            })}
            onClick={() => onOpenChange(false)}>
            {t("squads.invite.done")}
          </Button>
        </>
      }
      icon={<LinkIcon />}
      onOpenChange={(open) => {
        if (!open) copy.reset();
        onOpenChange(open);
      }}
      open={invite !== null}
      title={t("squads.invite.title", { name: squadName })}>
      {invite && (
        <div className='flex flex-col gap-3.5'>
          {invite.link && (
            <InviteShareField
              copied={isCopied(invite.link)}
              copying={copy.isPending}
              label={t("squads.invite.link")}
              onCopy={copy.mutate}
              text={invite.link}
            />
          )}
          <InviteShareField
            copied={isCopied(invite.code)}
            copying={copy.isPending}
            label={
              invite.link
                ? t("squads.ownServer.invite.codeOnly")
                : t("squads.invite.code")
            }
            onCopy={copy.mutate}
            text={invite.code}
          />
          {copy.isError && (
            <p className='text-destructive text-sm' role='alert'>
              {t("squads.invite.copyFailed")}
            </p>
          )}
          {onInviteSteamFriends && (
            <p className={SQUAD_FIELD_NOTICE}>
              <UserPlusIcon />
              {t("squads.ownServer.invite.steamFriendsHint")}
            </p>
          )}
        </div>
      )}
    </SquadPromptDialog>
  );
};
