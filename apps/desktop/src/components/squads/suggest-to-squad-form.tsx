import {
  addSquadPickInputSchema,
  MAX_PICK_NOTE_LENGTH,
} from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { DialogFooter } from "@deadlock-mods/ui/components/dialog";
import { Label } from "@deadlock-mods/ui/components/label";
import {
  RadioGroup,
  RadioGroupItem,
} from "@deadlock-mods/ui/components/radio-group";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { Textarea } from "@deadlock-mods/ui/components/textarea";
import { CheckCircleIcon, PaperPlaneTiltIcon } from "@phosphor-icons/react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { SuggestTarget } from "@/lib/squads/suggest-targets";
import { useAddSquadPick, useRemoveSquadPick } from "@/lib/squads/use-squads";
import { cn } from "@/lib/utils";
import { PICK_DIALOG } from "./squad-dialog-classes";
import {
  PROMPT_GHOST_BUTTON,
  PROMPT_PRIMARY_BUTTON,
} from "./prompt-button-classes";

type SuggestToSquadFormProps = {
  remoteId: string;
  serverOrigin: string;
  targets: SuggestTarget[];
  onDone: () => void;
};

export const SuggestToSquadForm = ({
  remoteId,
  serverOrigin,
  targets,
  onDone,
}: SuggestToSquadFormProps) => {
  const { t } = useTranslation();
  const squadLabelId = useId();
  const noteId = useId();
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const target =
    targets.find(({ squad }) => squad.id === chosenId) ??
    targets.find(({ blocked }) => blocked === null) ??
    targets[0];
  const add = useAddSquadPick(serverOrigin, target.squad.id);
  const undo = useRemoveSquadPick(serverOrigin, target.squad.id);
  const input = addSquadPickInputSchema.safeParse({
    remoteId,
    note: note.trim() || null,
  });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!input.success || target.blocked) return;
        add.mutate(input.data, {
          onSuccess: () => {
            toast.success(
              t("squads.suggest.done", { squad: target.squad.name }),
              {
                icon: <CheckCircleIcon className='size-4 text-[#7DD3A0]' />,
                classNames: {
                  toast:
                    "!gap-2.5 !rounded-[10px] !px-3.5 !py-3 !text-[13px] !font-semibold !leading-[1.33]",
                  actionButton:
                    "!h-auto !bg-transparent !px-0 !text-[13px] !font-semibold !text-primary",
                },
                action: {
                  label: t("squads.redesign.e.suggest.undo"),
                  onClick: () => undo.mutate(remoteId),
                },
              },
            );
            onDone();
          },
        });
      }}>
      <div className={PICK_DIALOG.body}>
        <div className={PICK_DIALOG.field}>
          <Label className={PICK_DIALOG.label} id={squadLabelId}>
            {t("squads.suggest.squad")}
          </Label>
          <RadioGroup
            aria-labelledby={squadLabelId}
            className='gap-1.5'
            onValueChange={setChosenId}
            value={target.blocked === null ? target.squad.id : ""}>
            {targets.map(({ squad, blocked }) => {
              const itemId = `${squadLabelId}-${squad.id}`;
              const selected = blocked === null && squad.id === target.squad.id;
              return (
                <label
                  className={cn(
                    "flex items-center gap-2.5 rounded-[8px] border px-[11px] py-[9px]",
                    selected && "border-primary bg-primary/[0.059]",
                    blocked === null
                      ? "cursor-pointer"
                      : "cursor-not-allowed bg-background opacity-50",
                  )}
                  htmlFor={itemId}
                  key={squad.id}>
                  <RadioGroupItem
                    className={cn(
                      "border-[1.5px] shadow-none [&_svg]:size-[9px]",
                      blocked !== null && "sr-only",
                    )}
                    disabled={blocked !== null}
                    id={itemId}
                    value={squad.id}
                  />
                  <span
                    className={cn(
                      "min-w-0 flex-1 truncate font-semibold text-[13px] leading-[1.33]",
                      blocked !== null && "text-muted-foreground",
                    )}>
                    {squad.name}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 text-[11px] leading-[1.33]",
                      blocked === null
                        ? "text-muted-foreground"
                        : "text-[#CFC8BC]",
                    )}>
                    {blocked
                      ? t(`squads.suggest.${blocked}`)
                      : t("squads.squad.members", {
                          count: squad.members.length,
                        })}
                  </span>
                </label>
              );
            })}
          </RadioGroup>
        </div>
        <div className={PICK_DIALOG.field}>
          <Label className={PICK_DIALOG.label} htmlFor={noteId}>
            {t("squads.picks.note")}
          </Label>
          <Textarea
            autoComplete='off'
            className='h-16 min-h-0 resize-none rounded-[8px] bg-background px-[11px] py-[9px] text-[13px] leading-[1.33] shadow-none md:text-[13px]'
            id={noteId}
            maxLength={MAX_PICK_NOTE_LENGTH}
            onChange={(event) => setNote(event.target.value)}
            placeholder={t("squads.picks.notePlaceholder")}
            value={note}
          />
        </div>
      </div>
      <DialogFooter className={PICK_DIALOG.footer}>
        <Button
          className={PROMPT_GHOST_BUTTON}
          onClick={onDone}
          type='button'
          variant='ghost'>
          {t("squads.suggest.cancel")}
        </Button>
        <Button
          className={PROMPT_PRIMARY_BUTTON}
          disabled={!input.success || target.blocked !== null || add.isPending}
          icon={<PaperPlaneTiltIcon className='size-4' />}
          type='submit'>
          {t("squads.suggest.submit")}
        </Button>
      </DialogFooter>
    </form>
  );
};
