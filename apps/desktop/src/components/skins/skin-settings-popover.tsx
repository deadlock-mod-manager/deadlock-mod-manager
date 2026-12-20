import { Button } from "@deadlock-mods/ui/components/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@deadlock-mods/ui/components/popover";
import { ArrowLeftRight, Settings, Shuffle } from "@deadlock-mods/ui/icons";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { HintAnchor } from "@/components/feature-hints/hint-anchor";
import { ModelPreviewToggle } from "@/components/settings/model-preview-toggle";
import { NextMatchSettings } from "@/components/settings/next-match-settings";
import { RandomizerSettings } from "@/components/skins/randomizer-settings";
import type { HeroModGroup } from "@/lib/mods/hero-mods";
import {
  nextMatchSkinsOn,
  nextMatchSkinsSupported,
} from "@/lib/next-match-skins";
import { HOT_SWAP_TOGGLE_ID } from "@/lib/squads/hot-swap-toggle";
import { usePersistedStore } from "@/lib/store";
import type { LocalMod } from "@/types/mods";

interface SkinSettingsPopoverProps {
  groups: ReadonlyMap<string, HeroModGroup<LocalMod>>;
  randomizedHeroes: string[];
  showRandomizer: boolean;
  heroHasSkins: boolean;
}

export const SkinSettingsPopover = ({
  groups,
  randomizedHeroes,
  showRandomizer,
  heroHasSkins,
}: SkinSettingsPopoverProps) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [focusSwap, setFocusSwap] = useState(false);
  const activeStatusId = useId();
  const randomizerOn = usePersistedStore(
    (state) => showRandomizer && state.skinRandomizerEnabled,
  );
  const swapsOn = usePersistedStore(nextMatchSkinsOn);
  const swapsSupported = nextMatchSkinsSupported();

  return (
    <HintAnchor
      eligible={swapsSupported && heroHasSkins && !swapsOn}
      hintId='wardrobe'
      onShowMe={() => {
        setFocusSwap(true);
        setOpen(true);
      }}>
      <div>
        <Popover
          onOpenChange={(next) => {
            if (!next) setFocusSwap(false);
            setOpen(next);
          }}
          open={open}>
          <PopoverTrigger asChild>
            <Button
              aria-describedby={
                randomizerOn || swapsOn ? activeStatusId : undefined
              }
              aria-label={t("skins.settings.title")}
              className='gap-2 px-3 aria-expanded:border-foreground/25 aria-expanded:bg-accent'
              variant='outline'>
              <Settings aria-hidden className='size-4 text-muted-foreground' />
              {t("skins.settings.open")}
              {(randomizerOn || swapsOn) && (
                <span className='ml-0.5 flex h-4 items-center gap-2 border-foreground/20 border-l pl-2.5 text-primary/85 [&_svg]:size-3.5'>
                  {randomizerOn && <Shuffle aria-hidden />}
                  {swapsOn && <ArrowLeftRight aria-hidden />}
                  <span className='sr-only' id={activeStatusId}>
                    {[
                      randomizerOn && t("skins.randomizer.title"),
                      swapsOn && t("wardrobe.switch.title"),
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                </span>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align='end'
            aria-label={t("skins.settings.title")}
            className='flex max-h-[var(--radix-popover-content-available-height)] w-[368px] max-w-[calc(100vw-2rem)] flex-col divide-y overflow-y-auto rounded-xl px-4 py-0 shadow-xl'
            collisionPadding={16}
            onOpenAutoFocus={(event) => {
              const target =
                focusSwap && document.getElementById(HOT_SWAP_TOGGLE_ID);
              if (!target) return;
              event.preventDefault();
              target.focus();
            }}
            sideOffset={8}>
            {showRandomizer && (
              <section className='py-4'>
                <RandomizerSettings
                  groups={groups}
                  randomizedHeroes={randomizedHeroes}
                />
              </section>
            )}
            {swapsSupported && (
              <section className='py-4'>
                <NextMatchSettings compact />
              </section>
            )}
            <section className='py-4'>
              <ModelPreviewToggle compact />
            </section>
          </PopoverContent>
        </Popover>
      </div>
    </HintAnchor>
  );
};
