import type { PresencePhaseKey } from "@deadlock-mods/deadlock-discord-presence";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { EditableDiscordCard } from "@/components/settings/game-presence/editable-discord-card";
import { HeroScopeSelect } from "@/components/settings/game-presence/hero-scope-select";
import { PhaseTabs } from "@/components/settings/game-presence/phase-tabs";
import { PresenceInspector } from "@/components/settings/game-presence/presence-inspector";
import { PresetBar } from "@/components/settings/game-presence/preset-bar";
import { SaveActions } from "@/components/settings/game-presence/save-actions";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { usePresenceDraft } from "@/hooks/use-presence-draft";
import { usePresencePreview } from "@/hooks/use-presence-preview";
import type { PresencePart, PresenceScope } from "@/types/game-presence";

// Long enough that half-typed image links are not loaded.
const PREVIEW_DELAY_MS = 400;

export const PresenceEditor = () => {
  const { t } = useTranslation();
  const draft = usePresenceDraft();
  const [phase, setPhase] = useState<PresencePhaseKey>("soloHideout");
  const [heroCodename, setHeroCodename] = useState<string | null>(null);
  const [part, setPart] = useState<PresencePart>({
    kind: "image",
    slot: "large",
  });
  // The game does not say whose hero is being watched.
  const hasHero = phase !== "spectating";
  const scope: PresenceScope = {
    phase,
    heroCodename: hasHero ? heroCodename : null,
  };
  const previewSetup = useDebouncedValue(draft.setup, PREVIEW_DELAY_MS);
  const { data: activity } = usePresencePreview(previewSetup, scope);

  return (
    <div className='flex flex-col gap-4 rounded-xl border border-border/50 bg-card/50 p-4 shadow-sm'>
      <div className='flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between'>
        <div className='space-y-1'>
          <h3 className='font-semibold text-base text-foreground'>
            {t("gamePresence.templatesTitle")}
          </h3>
          <p className='max-w-[72ch] text-pretty text-muted-foreground text-sm'>
            {t("gamePresence.templatesDescription")}
          </p>
        </div>
        <SaveActions draft={draft} />
      </div>
      <PresetBar draft={draft} />
      <PhaseTabs onSelect={setPhase} selected={phase} setup={draft.setup} />
      <div className='grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]'>
        <div className='flex min-w-0 flex-col gap-3.5'>
          <HeroScopeSelect
            disabled={!hasHero}
            onSelect={setHeroCodename}
            selected={scope.heroCodename}
            setup={draft.setup}
          />
          {activity && (
            <EditableDiscordCard
              activity={activity}
              onAddButton={() => {
                const { buttons } = draft.setup;
                draft.setSetup({
                  ...draft.setup,
                  buttons: [...buttons, { label: "", url: "" }],
                });
                setPart({ kind: "button", index: buttons.length });
              }}
              onSelect={setPart}
              part={part}
              setup={draft.setup}
            />
          )}
          <p className='text-pretty text-muted-foreground text-xs'>
            {t("gamePresence.card.everyPhaseNote")}
          </p>
        </div>
        <div className='min-w-0 border-border/50 xl:border-l xl:pl-5'>
          <PresenceInspector
            activity={activity}
            onChange={draft.setSetup}
            onSelect={setPart}
            part={part}
            scope={scope}
            setup={draft.setup}
          />
        </div>
      </div>
    </div>
  );
};
