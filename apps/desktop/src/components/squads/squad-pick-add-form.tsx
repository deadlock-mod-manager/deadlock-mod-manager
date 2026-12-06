import {
  addSquadPickInputSchema,
  MAX_PICK_NOTE_LENGTH,
  MAX_SQUAD_PICKS,
  type ModDto,
  type Squad,
} from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { DialogFooter } from "@deadlock-mods/ui/components/dialog";
import { Input } from "@deadlock-mods/ui/components/input";
import { Label } from "@deadlock-mods/ui/components/label";
import { PlusIcon } from "@phosphor-icons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { getMod } from "@/lib/api-client";
import { modDetailQueryKey } from "@/lib/mods/mod-query-cache";
import { STALE_TIME_API } from "@/lib/query-constants";
import { parsePickQuery, pickRemoteId } from "@/lib/squads/pick-search";
import { useAddSquadPick } from "@/lib/squads/use-squads";
import { cn } from "@/lib/utils";
import {
  PROMPT_GHOST_BUTTON,
  PROMPT_PRIMARY_BUTTON,
} from "./prompt-button-classes";
import { PICK_DIALOG } from "./squad-dialog-classes";
import { SquadPickSearch } from "./squad-pick-search";

type SquadPickAddFormProps = {
  serverOrigin: string;
  squad: Squad;
  onCancel: () => void;
  onAdded: () => void;
};

type AddProblem =
  | "full"
  | "chooseResult"
  | "invalidLink"
  | "alreadyAdded"
  | "notFound"
  | "unavailable";

export const SquadPickAddForm = ({
  serverOrigin,
  squad,
  onCancel,
  onAdded,
}: SquadPickAddFormProps) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const noteId = useId();
  const add = useAddSquadPick(serverOrigin, squad.id);
  const resolve = useMutation({
    mutationFn: (remoteId: string) =>
      queryClient.fetchQuery({
        queryKey: modDetailQueryKey(remoteId),
        queryFn: () => getMod(remoteId),
        staleTime: STALE_TIME_API,
      }),
    meta: { skipGlobalErrorHandler: true },
  });
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState<ModDto | null>(null);
  const [note, setNote] = useState("");

  const picks = squad.picks ?? [];
  const pickedIds = new Set(picks.map((pick) => pick.remoteId));
  const full = picks.length >= MAX_SQUAD_PICKS;
  const remoteId = pickRemoteId(text, chosen?.remoteId ?? null);
  const input = addSquadPickInputSchema.safeParse({
    remoteId,
    note: note.trim() || null,
  });
  const alreadyAdded = input.success && pickedIds.has(input.data.remoteId);
  const problem: AddProblem | null = full
    ? "full"
    : remoteId === null && parsePickQuery(text).kind === "search"
      ? "chooseResult"
      : remoteId !== null && !input.success
        ? "invalidLink"
        : alreadyAdded
          ? "alreadyAdded"
          : resolve.isError
            ? "notFound"
            : resolve.data?.downloadable === false
              ? "unavailable"
              : null;
  const invalid = problem !== null && problem !== "chooseResult";
  const listOpen = parsePickQuery(text).kind === "search";

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!input.success || alreadyAdded || full) return;
        const pick = input.data;
        resolve.mutate(pick.remoteId, {
          onSuccess: (mod) => {
            if (!mod.downloadable) return;
            add.mutate(pick, { onSuccess: onAdded });
          },
        });
      }}>
      <div className={PICK_DIALOG.body}>
        <SquadPickSearch
          chosenId={chosen?.remoteId ?? null}
          invalid={invalid}
          onChoose={(mod) => {
            setChosen(mod);
            resolve.reset();
          }}
          onValueChange={(next) => {
            setText(next);
            setChosen(null);
            resolve.reset();
          }}
          pickedIds={pickedIds}
          value={text}
        />
        {problem === null || problem === "chooseResult" ? (
          <p className='text-muted-foreground text-xs leading-[1.33]'>
            {t(
              problem === "chooseResult"
                ? "squads.picks.chooseResult"
                : "squads.redesign.e.picks.pasteHint",
            )}
          </p>
        ) : (
          <p
            className={cn(
              "text-red-400 text-xs leading-[1.45]",
              !listOpen && "-mt-2",
            )}
            role='alert'>
            {problem === "full"
              ? t("squads.redesign.e.picks.full", { max: MAX_SQUAD_PICKS })
              : t(`squads.picks.${problem}`)}
          </p>
        )}
        <div className={PICK_DIALOG.field}>
          <Label className={PICK_DIALOG.label} htmlFor={noteId}>
            {t("squads.picks.note")}
          </Label>
          <Input
            autoComplete='off'
            className={PICK_DIALOG.input}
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
          onClick={onCancel}
          type='button'
          variant='ghost'>
          {t("squads.suggest.cancel")}
        </Button>
        <Button
          className={PROMPT_PRIMARY_BUTTON}
          disabled={
            full ||
            !input.success ||
            alreadyAdded ||
            resolve.isPending ||
            add.isPending
          }
          icon={<PlusIcon className='size-4' />}
          type='submit'>
          {t("squads.suggest.submit")}
        </Button>
      </DialogFooter>
    </form>
  );
};
