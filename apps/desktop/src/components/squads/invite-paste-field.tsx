import { Button } from "@deadlock-mods/ui/components/button";
import { Input } from "@deadlock-mods/ui/components/input";
import { Label } from "@deadlock-mods/ui/components/label";
import { useTranslation } from "react-i18next";

const PASTE_INPUT_ID = "invite-steam-friend-id";

type InvitePasteFieldProps = {
  value: string;
  invalid: boolean;
  canAdd: boolean;
  onChange: (value: string) => void;
  onAdd: () => void;
};

export const InvitePasteField = ({
  value,
  invalid,
  canAdd,
  onChange,
  onAdd,
}: InvitePasteFieldProps) => {
  const { t } = useTranslation();
  return (
    <div className='shrink-0 space-y-2'>
      <Label htmlFor={PASTE_INPUT_ID}>{t("squads.inviteFriends.paste")}</Label>
      <div className='flex gap-2'>
        <Input
          autoComplete='off'
          className='font-mono'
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
        <Button
          disabled={!canAdd}
          onClick={onAdd}
          type='button'
          variant='secondary'>
          {t("squads.inviteFriends.add")}
        </Button>
      </div>
      {invalid && (
        <p className='text-destructive text-sm' role='alert'>
          {t("squads.inviteFriends.invalidId")}
        </p>
      )}
    </div>
  );
};
