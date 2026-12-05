import { MAX_PICK_NOTE_LENGTH, type SquadPick } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { Input } from "@deadlock-mods/ui/components/input";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useUpdateSquadPickNote } from "@/lib/squads/use-squads";

type SquadPickNoteEditorProps = {
  serverOrigin: string;
  squadId: string;
  pick: SquadPick;
  onClose: () => void;
};

/** Enter saves and Escape cancels; a blank note clears it. */
export const SquadPickNoteEditor = ({
  serverOrigin,
  squadId,
  pick,
  onClose,
}: SquadPickNoteEditorProps) => {
  const { t } = useTranslation();
  const update = useUpdateSquadPickNote(serverOrigin, squadId);
  const [note, setNote] = useState(pick.note ?? "");

  const save = () => {
    if (update.isPending) return;
    const next = note.trim() || null;
    if (next === (pick.note ?? null)) {
      onClose();
      return;
    }
    update.mutate(
      { remoteId: pick.remoteId, note: next },
      { onSuccess: onClose },
    );
  };

  return (
    <div className='flex flex-wrap items-center gap-2'>
      <Input
        aria-label={t("squads.picks.note")}
        autoComplete='off'
        autoFocus
        className='h-8 min-w-0 flex-1'
        maxLength={MAX_PICK_NOTE_LENGTH}
        onChange={(event) => setNote(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            save();
          } else if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          }
        }}
        placeholder={t("squads.picks.notePlaceholder")}
        value={note}
      />
      <Button disabled={update.isPending} onClick={save} size='sm'>
        {t("squads.picks.saveNote")}
      </Button>
      <Button onClick={onClose} size='sm' variant='ghost'>
        {t("squads.picks.cancelNote")}
      </Button>
    </div>
  );
};
