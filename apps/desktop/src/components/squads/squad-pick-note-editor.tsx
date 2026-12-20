import { MAX_PICK_NOTE_LENGTH, type SquadPick } from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { Input } from "@deadlock-mods/ui/components/input";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useUpdateSquadPickNote } from "@/lib/squads/use-squads";
import { squadButtonVariants } from "./squad-button-variants";
import { useSquadsSession } from "./squads-session-context";

type SquadPickNoteEditorProps = {
  squadId: string;
  pick: SquadPick;
  onClose: () => void;
};

/** Enter saves and Escape cancels; a blank note clears it. */
export const SquadPickNoteEditor = ({
  squadId,
  pick,
  onClose,
}: SquadPickNoteEditorProps) => {
  const { t } = useTranslation();
  const { serverOrigin } = useSquadsSession();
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
        className='h-8 min-w-0 flex-1 rounded-[7px] border-primary bg-background px-[9px] text-xs leading-[1.33] shadow-none focus-visible:ring-0 md:text-xs'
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
      <Button
        className={squadButtonVariants({ size: "prompt", variant: "ghost" })}
        onClick={onClose}
        size='sm'
        variant='ghost'>
        {t("squads.picks.cancelNote")}
      </Button>
      <Button
        className={squadButtonVariants({ size: "row", variant: "primary" })}
        disabled={update.isPending}
        onClick={save}
        size='sm'>
        {t("squads.picks.saveNote")}
      </Button>
    </div>
  );
};
