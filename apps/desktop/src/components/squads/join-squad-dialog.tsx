import { joinSquadInputSchema, type Squad } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { Input } from "@deadlock-mods/ui/components/input";
import { Label } from "@deadlock-mods/ui/components/label";
import { ShieldWarningIcon, SignInIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { classifySquadError } from "@/lib/squads/squads-api";
import { useJoinSquad } from "@/lib/squads/use-squads";
import { parseInviteInput } from "@/lib/sync/invite-link";
import { cn } from "@/lib/utils";
import {
  PROMPT_GHOST_BUTTON,
  PROMPT_PRIMARY_BUTTON,
} from "./prompt-button-classes";
import {
  SQUAD_FIELD_INPUT,
  SQUAD_FIELD_LABEL,
  SQUAD_FIELD_NOTICE,
} from "./squad-dialog-field-classes";
import { SquadPromptDialog } from "./squad-prompt-dialog";

const FORM_ID = "join-squad-form";
const CODE_INPUT_ID = "join-squad-code";
const CODE_ERROR_ID = "join-squad-code-error";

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
  const errorKind = join.error ? classifySquadError(join.error) : null;
  const close = () => {
    join.reset();
    onOpenChange(false);
  };

  return (
    <SquadPromptDialog
      description={t("squads.join.description")}
      footer={
        <>
          <Button
            className={PROMPT_GHOST_BUTTON}
            onClick={close}
            type='button'
            variant='ghost'>
            {t("squads.join.cancel")}
          </Button>
          <Button
            className={PROMPT_PRIMARY_BUTTON}
            disabled={!input.success || join.isPending}
            form={FORM_ID}
            icon={<SignInIcon className='size-4' />}
            type='submit'>
            {t("squads.join.submit")}
          </Button>
        </>
      }
      icon={<SignInIcon />}
      onOpenChange={(next) => {
        if (next) onOpenChange(true);
        else close();
      }}
      open={open}
      title={t("squads.redesign.e.join.title")}>
      <form
        className='flex flex-col gap-3.5'
        id={FORM_ID}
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
        <div className='flex flex-col gap-1.5'>
          <Label className={SQUAD_FIELD_LABEL} htmlFor={CODE_INPUT_ID}>
            {t("squads.join.code")}
          </Label>
          <Input
            aria-describedby={errorKind ? CODE_ERROR_ID : undefined}
            aria-invalid={errorKind !== null}
            autoComplete='off'
            className={cn(
              SQUAD_FIELD_INPUT,
              "font-mono",
              errorKind && "border-red-400 focus-visible:border-red-400",
            )}
            id={CODE_INPUT_ID}
            onChange={(event) => {
              setCode(event.target.value);
              if (join.isError) join.reset();
            }}
            spellCheck={false}
            value={code}
          />
          {errorKind && (
            <p
              className='text-red-400 text-xs leading-[1.45]'
              id={CODE_ERROR_ID}
              role='alert'>
              {errorKind === "notFound"
                ? t("squads.redesign.e.join.notFound")
                : t(`squads.errors.${errorKind}`)}
            </p>
          )}
        </div>
        <p className={SQUAD_FIELD_NOTICE}>
          <ShieldWarningIcon />
          {t("squads.redesign.e.join.rateLimit")}
        </p>
      </form>
    </SquadPromptDialog>
  );
};
