import { Button } from "@deadlock-mods/ui/components/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@deadlock-mods/ui/components/popover";
import { Shuffle } from "@deadlock-mods/ui/icons";
import { SlidersHorizontalIcon, SwapIcon } from "@phosphor-icons/react";
import { useState } from "react";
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
            <Button className='gap-2 aria-expanded:bg-accent' variant='outline'>
              <SlidersHorizontalIcon
                aria-hidden
                className='size-4 text-muted-foreground'
              />
              {t("skins.settings.title")}
              {(randomizerOn || swapsOn) && (
                <span className='flex items-center gap-1 text-primary'>
                  {randomizerOn && <Shuffle aria-hidden className='size-3.5' />}
                  {swapsOn && (
                    <SwapIcon aria-hidden className='size-3.5' weight='bold' />
                  )}
                  <span className='sr-only'>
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
            className='flex max-h-[var(--radix-popover-content-available-height)] w-[360px] max-w-[calc(100vw-2rem)] flex-col divide-y overflow-y-auto rounded-xl p-0 shadow-lg'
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
              <section className='flex flex-col gap-3 p-4'>
                <RandomizerSettings
                  groups={groups}
                  randomizedHeroes={randomizedHeroes}
                />
              </section>
            )}
            {swapsSupported && (
              <section className='flex flex-col gap-3 p-4'>
                <NextMatchSettings compact />
              </section>
            )}
            <section className='flex flex-col gap-3 p-4'>
              <ModelPreviewToggle compact />
            </section>
          </PopoverContent>
        </Popover>
      </div>
    </HintAnchor>
  );
};
