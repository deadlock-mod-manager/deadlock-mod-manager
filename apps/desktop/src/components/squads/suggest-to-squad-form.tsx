import {
  addSquadPickInputSchema,
  MAX_PICK_NOTE_LENGTH,
} from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { DialogFooter } from "@deadlock-mods/ui/components/dialog";
import { Input } from "@deadlock-mods/ui/components/input";
import { Label } from "@deadlock-mods/ui/components/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@deadlock-mods/ui/components/select";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { SuggestTarget } from "@/lib/squads/suggest-targets";
import { useAddSquadPick } from "@/lib/squads/use-squads";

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
  const squadId = useId();
  const noteId = useId();
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const target =
    targets.find(({ squad }) => squad.id === chosenId) ??
    targets.find(({ blocked }) => blocked === null) ??
    targets[0];
  const add = useAddSquadPick(serverOrigin, target.squad.id);
  const input = addSquadPickInputSchema.safeParse({
    remoteId,
    note: note.trim() || null,
  });

  return (
    <form
      className='space-y-4'
      onSubmit={(event) => {
        event.preventDefault();
        if (!input.success || target.blocked) return;
        add.mutate(input.data, {
          onSuccess: () => {
            toast.success(
              t("squads.suggest.done", { squad: target.squad.name }),
            );
            onDone();
          },
        });
      }}>
      {targets.length > 1 ? (
        <div className='space-y-2'>
          <Label htmlFor={squadId}>{t("squads.suggest.squad")}</Label>
          <Select onValueChange={setChosenId} value={target.squad.id}>
            <SelectTrigger className='normal-case' id={squadId}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {targets.map(({ squad, blocked }) => (
                <SelectItem
                  disabled={blocked !== null}
                  key={squad.id}
                  value={squad.id}>
                  {blocked
                    ? `${squad.name} (${t(`squads.suggest.${blocked}`)})`
                    : squad.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : (
        <p className='text-sm'>
          {target.squad.name}
          {target.blocked && (
            <span className='text-muted-foreground'>
              {" "}
              ({t(`squads.suggest.${target.blocked}`)})
            </span>
          )}
        </p>
      )}
      <div className='space-y-2'>
        <Label htmlFor={noteId}>{t("squads.picks.note")}</Label>
        <Input
          autoComplete='off'
          id={noteId}
          maxLength={MAX_PICK_NOTE_LENGTH}
          onChange={(event) => setNote(event.target.value)}
          value={note}
        />
      </div>
      <DialogFooter>
        <Button onClick={onDone} type='button' variant='outline'>
          {t("squads.suggest.cancel")}
        </Button>
        <Button
          disabled={!input.success || target.blocked !== null || add.isPending}
          type='submit'>
          {t("squads.suggest.submit")}
        </Button>
      </DialogFooter>
    </form>
  );
};
