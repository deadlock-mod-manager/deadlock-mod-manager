import {
  addSquadPickInputSchema,
  MAX_PICK_NOTE_LENGTH,
  type ModDto,
  type Squad,
} from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { Input } from "@deadlock-mods/ui/components/input";
import { Label } from "@deadlock-mods/ui/components/label";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { getMod } from "@/lib/api-client";
import { modDetailQueryKey } from "@/lib/mods/mod-query-cache";
import { STALE_TIME_API } from "@/lib/query-constants";
import { parsePickQuery, pickRemoteId } from "@/lib/squads/pick-search";
import { useAddSquadPick } from "@/lib/squads/use-squads";
import { SquadPickSearch } from "./squad-pick-search";

type SquadPickAddFormProps = {
  serverOrigin: string;
  squad: Squad;
};

export const SquadPickAddForm = ({
  serverOrigin,
  squad,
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

  const remoteId = pickRemoteId(text, chosen?.remoteId ?? null);
  const input = addSquadPickInputSchema.safeParse({
    remoteId,
    note: note.trim() || null,
  });
  const alreadyAdded =
    input.success &&
    (squad.picks ?? []).some((pick) => pick.remoteId === input.data.remoteId);
  const problem =
    remoteId === null && parsePickQuery(text).kind === "search"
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

  return (
    <form
      className='flex flex-col gap-2'
      onSubmit={(event) => {
        event.preventDefault();
        if (!input.success || alreadyAdded) return;
        const pick = input.data;
        resolve.mutate(pick.remoteId, {
          onSuccess: (mod) => {
            if (!mod.downloadable) return;
            add.mutate(pick, {
              onSuccess: () => {
                setText("");
                setChosen(null);
                setNote("");
                resolve.reset();
              },
            });
          },
        });
      }}>
      <div className='grid items-end gap-2 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)_auto]'>
        <div className='space-y-1'>
          <SquadPickSearch
            chosen={chosen !== null}
            onChoose={(mod) => {
              setChosen(mod);
              setText(mod.name);
              resolve.reset();
            }}
            onValueChange={(next) => {
              setText(next);
              setChosen(null);
              resolve.reset();
            }}
            value={text}
          />
        </div>
        <div className='space-y-1'>
          <Label htmlFor={noteId}>{t("squads.picks.note")}</Label>
          <Input
            autoComplete='off'
            id={noteId}
            maxLength={MAX_PICK_NOTE_LENGTH}
            onChange={(event) => setNote(event.target.value)}
            placeholder={t("squads.picks.notePlaceholder")}
            value={note}
          />
        </div>
        <Button
          disabled={
            !input.success || alreadyAdded || resolve.isPending || add.isPending
          }
          size='sm'
          type='submit'>
          {t("squads.picks.add")}
        </Button>
      </div>
      {problem && (
        <p className='text-muted-foreground text-xs'>
          {t(`squads.picks.${problem}`)}
        </p>
      )}
    </form>
  );
};
