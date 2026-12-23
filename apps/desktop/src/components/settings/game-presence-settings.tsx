import { Label } from "@deadlock-mods/ui/components/label";
import { Switch } from "@deadlock-mods/ui/components/switch";
import { useTranslation } from "react-i18next";
import { HidePartySizeToggle } from "@/components/settings/game-presence/hide-party-size-toggle";
import { PresenceEditor } from "@/components/settings/game-presence/presence-editor";
import { SwitchStatus } from "@/components/settings/setting-row";
import { usePersistedStore } from "@/lib/store";

const ENABLE_DESCRIPTION_ID = "toggle-game-presence-description";

export const GamePresenceSettings = () => {
  const { t } = useTranslation();
  const enabled = usePersistedStore((state) => state.gamePresenceEnabled);
  const setEnabled = usePersistedStore((state) => state.setGamePresenceEnabled);

  return (
    <div className='flex flex-col gap-4'>
      <div className='rounded-lg border border-border/50 bg-background/60 p-4'>
        <div className='flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between'>
          <div className='min-w-0 space-y-1'>
            <Label className='font-semibold text-base'>
              {t("gamePresence.title")}
            </Label>
            <p
              className='max-w-[72ch] text-pretty text-muted-foreground text-sm'
              id={ENABLE_DESCRIPTION_ID}>
              {t("gamePresence.description")}
            </p>
          </div>
          <div className='flex shrink-0 items-center gap-2'>
            <Switch
              aria-describedby={ENABLE_DESCRIPTION_ID}
              aria-label={t("gamePresence.title")}
              checked={enabled}
              id='toggle-game-presence'
              onCheckedChange={setEnabled}
            />
            <SwitchStatus checked={enabled} htmlFor='toggle-game-presence' />
          </div>
        </div>
        <div className='mt-4 border-border/50 border-t pt-4'>
          <HidePartySizeToggle />
        </div>
      </div>
      <PresenceEditor />
    </div>
  );
};
