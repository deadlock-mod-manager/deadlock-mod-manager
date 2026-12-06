import { Input } from "@deadlock-mods/ui/components/input";
import { Label } from "@deadlock-mods/ui/components/label";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import {
  SQUAD_FIELD_INPUT,
  SQUAD_FIELD_LABEL,
} from "./squad-dialog-field-classes";

const PASTE_INPUT_ID = "invite-steam-friend-id";
const PASTE_HINT_ID = "invite-steam-friend-hint";

type InvitePasteFieldProps = {
  value: string;
  error: string | null;
  canAdd: boolean;
  onChange: (value: string) => void;
  onAdd: () => void;
};

export const InvitePasteField = ({
  value,
  error,
  canAdd,
  onChange,
  onAdd,
}: InvitePasteFieldProps) => {
  const { t } = useTranslation();
  return (
    <div className='flex shrink-0 flex-col gap-1.5'>
      <Label className={SQUAD_FIELD_LABEL} htmlFor={PASTE_INPUT_ID}>
        {t("squads.redesign.e.inviteFriends.pasteLabel")}
      </Label>
      <div className='relative'>
        <Input
          aria-describedby={PASTE_HINT_ID}
          aria-invalid={error !== null}
          autoComplete='off'
          className={cn(
            SQUAD_FIELD_INPUT,
            "pr-16 font-mono",
            error !== null && "border-red-400 focus-visible:border-red-400",
          )}
          id={PASTE_INPUT_ID}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            onAdd();
          }}
          spellCheck={false}
          value={value}
        />
        <button
          className='-translate-y-1/2 absolute top-1/2 right-3 font-semibold text-primary text-xs leading-[1.21] disabled:opacity-40'
          disabled={!canAdd}
          onClick={onAdd}
          type='button'>
          {t("squads.inviteFriends.add")}
        </button>
      </div>
      {error !== null ? (
        <p
          className='text-red-400 text-xs leading-[1.45]'
          id={PASTE_HINT_ID}
          role='alert'>
          {error}
        </p>
      ) : (
        <p
          className='text-muted-foreground text-xs leading-[1.45]'
          id={PASTE_HINT_ID}>
          {t("squads.redesign.e.inviteFriends.pasteHint")}
        </p>
      )}
    </div>
  );
};
