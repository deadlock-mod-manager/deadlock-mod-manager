import type {
  PresencePhaseKey,
  PresenceSetup,
} from "@deadlock-mods/deadlock-discord-presence";
import { cn } from "@deadlock-mods/ui/lib/utils";
import { useTranslation } from "react-i18next";
import { PRESENCE_PHASE_KEYS } from "@/lib/game-presence/constants";
import { customizedPhases } from "@/lib/game-presence/setup";

interface PhaseTabsProps {
  setup: PresenceSetup;
  selected: PresencePhaseKey;
  onSelect: (phase: PresencePhaseKey) => void;
}

export const PhaseTabs = ({ setup, selected, onSelect }: PhaseTabsProps) => {
  const { t } = useTranslation();
  const customized = customizedPhases(setup);

  return (
    <div className='space-y-2'>
      <div
        aria-label={t("gamePresence.phaseSelectorTitle")}
        className='flex flex-wrap gap-1 rounded-lg border border-border/50 bg-background/40 p-1'
        role='group'>
        {PRESENCE_PHASE_KEYS.map((phase) => (
          <button
            aria-pressed={phase === selected}
            className={cn(
              "relative flex h-8 items-center rounded-md px-2.5 font-medium text-[13px] text-muted-foreground transition-colors hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring",
              phase === selected && "bg-primary/10 text-foreground",
            )}
            key={phase}
            onClick={() => onSelect(phase)}
            type='button'>
            {t(`gamePresence.phases.${phase}`)}
            {customized.has(phase) && (
              <span className='absolute top-1 right-1 size-1.5 rounded-full bg-primary'>
                <span className='sr-only'>
                  {t("gamePresence.customizedPhase")}
                </span>
              </span>
            )}
          </button>
        ))}
      </div>
      <p className='text-muted-foreground text-xs'>
        {t(`gamePresence.phaseDescriptions.${selected}`)}
      </p>
    </div>
  );
};
