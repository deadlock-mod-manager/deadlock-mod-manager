import {
  createSquadInputSchema,
  MAX_SQUAD_NAME_LENGTH,
  type Squad,
  type SquadInvite,
} from "@deadlock-mods/shared";
import { Button } from "@deadlock-mods/ui/components/button";
import { Input } from "@deadlock-mods/ui/components/input";
import { Label } from "@deadlock-mods/ui/components/label";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@deadlock-mods/ui/components/toggle-group";
import { PlusIcon, UsersThreeIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useCreateSquad } from "@/lib/squads/use-squads";
import {
  PROMPT_GHOST_BUTTON,
  PROMPT_PRIMARY_BUTTON,
} from "./prompt-button-classes";
import {
  SQUAD_FIELD_INPUT,
  SQUAD_FIELD_LABEL,
} from "./squad-dialog-field-classes";
import { SquadPromptDialog } from "./squad-prompt-dialog";

const FORM_ID = "create-squad-form";
const NAME_INPUT_ID = "create-squad-name";
const DURATION_LABEL_ID = "create-squad-duration";

const DURATION_OPTIONS = [
  { key: "6", hours: 6, labelKey: "squads.create.duration6" },
  { key: "24", hours: 24, labelKey: "squads.create.duration24" },
  { key: "always", hours: null, labelKey: "squads.create.durationAlways" },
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
  const [durationKey, setDurationKey] = useState<string>("always");

  const duration = DURATION_OPTIONS.find(
    (option) => option.key === durationKey,
  );
  const input = createSquadInputSchema.safeParse({
    name,
    durationHours: duration?.hours,
  });

  return (
    <SquadPromptDialog
      description={t("squads.redesign.e.create.description")}
      footer={
        <>
          <Button
            className={PROMPT_GHOST_BUTTON}
            onClick={() => onOpenChange(false)}
            type='button'
            variant='ghost'>
            {t("squads.create.cancel")}
          </Button>
          <Button
            className={PROMPT_PRIMARY_BUTTON}
            disabled={!input.success || create.isPending}
            form={FORM_ID}
            icon={<PlusIcon className='size-4' />}
            type='submit'>
            {t("squads.create.submit")}
          </Button>
        </>
      }
      icon={<UsersThreeIcon />}
      onOpenChange={onOpenChange}
      open={open}
      title={t("squads.create.title")}>
      <form
        className='flex flex-col gap-3.5'
        id={FORM_ID}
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
        <div className='flex flex-col gap-1.5'>
          <Label className={SQUAD_FIELD_LABEL} htmlFor={NAME_INPUT_ID}>
            {t("squads.create.name")}
          </Label>
          <Input
            autoComplete='off'
            className={SQUAD_FIELD_INPUT}
            id={NAME_INPUT_ID}
            maxLength={MAX_SQUAD_NAME_LENGTH}
            onChange={(event) => setName(event.target.value)}
            value={name}
          />
        </div>
        <div className='flex flex-col gap-1.5'>
          <Label className={SQUAD_FIELD_LABEL} id={DURATION_LABEL_ID}>
            {t("squads.redesign.e.create.duration")}
          </Label>
          <ToggleGroup
            aria-labelledby={DURATION_LABEL_ID}
            className='grid grid-cols-3 gap-0.5 rounded-[8px] bg-[#1E1A18] p-[3px]'
            onValueChange={(value) => {
              if (value) setDurationKey(value);
            }}
            type='single'
            value={durationKey}>
            {DURATION_OPTIONS.map((option) => (
              <ToggleGroupItem
                className='h-auto min-w-0 rounded-[6px] px-2.5 py-1.5 font-medium text-[#CFC8BC] text-xs leading-[1.21] hover:bg-white/5 hover:text-foreground data-[state=on]:bg-primary data-[state=on]:font-bold data-[state=on]:text-primary-foreground'
                key={option.key}
                value={option.key}>
                {t(option.labelKey)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <p className='text-muted-foreground text-xs leading-[1.21]'>
            {t("squads.redesign.e.create.inviteExpiry")}
          </p>
        </div>
      </form>
    </SquadPromptDialog>
  );
};
