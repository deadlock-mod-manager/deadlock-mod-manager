import type {
  PresenceButton,
  PresenceSetup,
} from "@deadlock-mods/deadlock-discord-presence";
import { Button } from "@deadlock-mods/ui/components/button";
import { Input } from "@deadlock-mods/ui/components/input";
import { Label } from "@deadlock-mods/ui/components/label";
import { TrashIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { InspectorHeader } from "@/components/settings/game-presence/inspector-header";
import {
  MAX_BUTTON_LABEL,
  MAX_BUTTON_LINK,
} from "@/lib/game-presence/constants";
import { isButtonLink } from "@/lib/game-presence/setup";

interface ButtonInspectorProps {
  index: number;
  setup: PresenceSetup;
  onChange: (setup: PresenceSetup) => void;
  onRemoved: () => void;
}

export const ButtonInspector = ({
  index,
  setup,
  onChange,
  onRemoved,
}: ButtonInspectorProps) => {
  const { t } = useTranslation();
  const button = setup.buttons[index];
  // Discarding or switching presets can remove the selected button.
  if (!button) return null;

  const update = (changes: Partial<PresenceButton>) =>
    onChange({
      ...setup,
      buttons: setup.buttons.map((entry, position) =>
        position === index ? { ...entry, ...changes } : entry,
      ),
    });
  const linkInvalid = button.url.trim() !== "" && !isButtonLink(button.url);

  return (
    <div className='flex flex-col gap-4'>
      <InspectorHeader
        title={t("gamePresence.parts.button", { number: index + 1 })}
      />
      <div className='space-y-1.5'>
        <Label
          className='block text-xs leading-4'
          htmlFor='game-presence-button-label'>
          {t("gamePresence.button.label")}
        </Label>
        <Input
          className='h-9 bg-background/70'
          id='game-presence-button-label'
          maxLength={MAX_BUTTON_LABEL}
          onChange={(event) => update({ label: event.target.value })}
          value={button.label}
        />
        <p className='text-[11px] text-muted-foreground leading-[14px]'>
          {t("gamePresence.button.length", {
            used: button.label.length,
            max: MAX_BUTTON_LABEL,
          })}
        </p>
      </div>
      <div className='space-y-1.5'>
        <Label
          className='block text-xs leading-4'
          htmlFor='game-presence-button-link'>
          {t("gamePresence.button.link")}
        </Label>
        <Input
          aria-invalid={linkInvalid}
          className='h-9 bg-background/70'
          id='game-presence-button-link'
          maxLength={MAX_BUTTON_LINK}
          onChange={(event) => update({ url: event.target.value })}
          placeholder='https://'
          value={button.url}
        />
        {linkInvalid && (
          <p
            className='text-[11px] text-destructive leading-[14px]'
            role='alert'>
            {t("gamePresence.button.linkInvalid")}
          </p>
        )}
      </div>
      <Button
        className='self-start'
        icon={<TrashIcon aria-hidden />}
        onClick={() => {
          onChange({
            ...setup,
            buttons: setup.buttons.filter((_, position) => position !== index),
          });
          onRemoved();
        }}
        size='sm'
        variant='outline'>
        {t("gamePresence.button.remove")}
      </Button>
    </div>
  );
};
