import {
  createSquadInputSchema,
  MAX_SQUAD_NAME_LENGTH,
  type Squad,
  type SquadInvite,
} from "@deadlock-mods/shared";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@deadlock-mods/ui/components/select";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useCreateSquad } from "@/lib/squads/use-squads";

const NAME_INPUT_ID = "create-squad-name";
const DURATION_SELECT_ID = "create-squad-duration";

const DURATION_OPTIONS = [
  { key: "always", hours: null, labelKey: "squads.create.durationAlways" },
  { key: "6", hours: 6, labelKey: "squads.create.duration6" },
  { key: "24", hours: 24, labelKey: "squads.create.duration24" },
] as const;

type CreateSquadDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  serverOrigin: string;
  onCreated: (squad: Squad, invite: SquadInvite) => void;
};

export const CreateSquadDialog = ({
  open,
  onOpenChange,
  serverOrigin,
  onCreated,
}: CreateSquadDialogProps) => {
  const { t } = useTranslation();
  const create = useCreateSquad(serverOrigin);
  const [name, setName] = useState("");
  const [durationKey, setDurationKey] = useState<string>(
    DURATION_OPTIONS[0].key,
  );

  const duration = DURATION_OPTIONS.find(
    (option) => option.key === durationKey,
  );
  const input = createSquadInputSchema.safeParse({
    name,
    durationHours: duration?.hours,
  });

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("squads.create.title")}</DialogTitle>
          <DialogDescription>
            {t("squads.create.description")}
          </DialogDescription>
        </DialogHeader>
        <form
          className='space-y-4'
          onSubmit={(event) => {
            event.preventDefault();
            if (!input.success) return;
            create.mutate(input.data, {
              onSuccess: ({ squad, invite }) => {
                setName("");
                onOpenChange(false);
                onCreated(squad, invite);
              },
            });
          }}>
          <div className='space-y-2'>
            <Label htmlFor={NAME_INPUT_ID}>{t("squads.create.name")}</Label>
            <Input
              autoComplete='off'
              id={NAME_INPUT_ID}
              maxLength={MAX_SQUAD_NAME_LENGTH}
              onChange={(event) => setName(event.target.value)}
              value={name}
            />
          </div>
          <div className='space-y-2'>
            <Label htmlFor={DURATION_SELECT_ID}>
              {t("squads.create.duration")}
            </Label>
            <Select onValueChange={setDurationKey} value={durationKey}>
              <SelectTrigger className='normal-case' id={DURATION_SELECT_ID}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DURATION_OPTIONS.map((option) => (
                  <SelectItem key={option.key} value={option.key}>
                    {t(option.labelKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button
              onClick={() => onOpenChange(false)}
              type='button'
              variant='outline'>
              {t("squads.create.cancel")}
            </Button>
            <Button disabled={!input.success || create.isPending} type='submit'>
              {t("squads.create.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
