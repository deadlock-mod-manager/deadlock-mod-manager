import type { SquadInvite } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { useMutation } from "@tanstack/react-query";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { useTranslation } from "react-i18next";
import { createLogger } from "@/lib/logger";
import { formatSquadDate } from "./format-squad-date";

const logger = createLogger("squads");

type InviteCodeDialogProps = {
  /** Closed while null; the code is shown only here and never stored. */
  invite: SquadInvite | null;
  squadName: string;
  onOpenChange: (open: boolean) => void;
};

export const InviteCodeDialog = ({
  invite,
  squadName,
  onOpenChange,
}: InviteCodeDialogProps) => {
  const { t, i18n } = useTranslation();
  const copy = useMutation({
    mutationFn: (text: string) => writeText(text),
    meta: { skipGlobalErrorHandler: true },
    onError: (error) => {
      logger.withError(error).warn("Failed to copy the invite code");
    },
  });
  const shared = invite?.link ?? invite?.code ?? "";

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) copy.reset();
        onOpenChange(open);
      }}
      open={invite !== null}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {t("squads.invite.title", { name: squadName })}
          </DialogTitle>
          {invite && (
            <DialogDescription>
              {t(
                invite.link
                  ? "squads.invite.linkDescription"
                  : "squads.invite.description",
                { date: formatSquadDate(invite.expiresAt, i18n.language) },
              )}
            </DialogDescription>
          )}
        </DialogHeader>
        {invite && (
          <div className='space-y-2'>
            <div className='flex items-center gap-2'>
              <code
                aria-label={t(
                  invite.link ? "squads.invite.link" : "squads.invite.code",
                )}
                className='min-w-0 flex-1 select-all overflow-x-auto whitespace-nowrap rounded-md border bg-muted px-3 py-2 font-mono text-sm'>
                {shared}
              </code>
              <Button
                disabled={copy.isPending}
                onClick={() => copy.mutate(shared)}
                variant='outline'>
                {copy.isSuccess
                  ? t("squads.invite.copied")
                  : t("squads.invite.copy")}
              </Button>
            </div>
            {copy.isError && (
              <p className='text-destructive text-sm' role='alert'>
                {t("squads.invite.copyFailed")}
              </p>
            )}
          </div>
        )}
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>
            {t("squads.invite.done")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
