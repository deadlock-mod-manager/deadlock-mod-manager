import { joinSquadInputSchema, type Squad } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@deadlock-mods/ui/components/dialog";
import { Input } from "@deadlock-mods/ui/components/input";
import { Label } from "@deadlock-mods/ui/components/label";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useJoinSquad } from "@/lib/squads/use-squads";
import { parseInviteInput } from "@/lib/sync/invite-link";

const CODE_INPUT_ID = "join-squad-code";

type JoinSquadDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  serverOrigin: string;
  onJoined: (squad: Squad) => void;
};

/** A pasted invite link counts only when it is for this server. */
const codeFrom = (value: string, serverOrigin: string): string | null => {
  const link = parseInviteInput(value);
  if (link === null) return value;
  return link.origin === serverOrigin ? link.code : null;
};

export const JoinSquadDialog = ({
  open,
  onOpenChange,
  serverOrigin,
  onJoined,
}: JoinSquadDialogProps) => {
  const { t } = useTranslation();
  const join = useJoinSquad(serverOrigin);
  const [code, setCode] = useState("");
  const input = joinSquadInputSchema.safeParse({
    code: codeFrom(code, serverOrigin),
  });

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("squads.join.title")}</DialogTitle>
          <DialogDescription>{t("squads.join.description")}</DialogDescription>
        </DialogHeader>
        <form
          className='space-y-4'
          onSubmit={(event) => {
            event.preventDefault();
            if (!input.success) return;
            join.mutate(input.data, {
              onSuccess: (squad) => {
                setCode("");
                onOpenChange(false);
                onJoined(squad);
              },
            });
          }}>
          <div className='space-y-2'>
            <Label htmlFor={CODE_INPUT_ID}>{t("squads.join.code")}</Label>
            <Input
              autoComplete='off'
              className='font-mono'
              id={CODE_INPUT_ID}
              onChange={(event) => setCode(event.target.value)}
              spellCheck={false}
              value={code}
            />
          </div>
          <DialogFooter>
            <Button
              onClick={() => onOpenChange(false)}
              type='button'
              variant='outline'>
              {t("squads.join.cancel")}
            </Button>
            <Button disabled={!input.success || join.isPending} type='submit'>
              {t("squads.join.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
