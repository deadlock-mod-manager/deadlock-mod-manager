import { Button } from "@deadlock-mods/ui/components/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@deadlock-mods/ui/components/popover";
import { ArrowLeftRight } from "@deadlock-mods/ui/icons";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { HintAnchor } from "@/components/feature-hints/hint-anchor";
import { NextMatchSettings } from "@/components/settings/next-match-settings";
import { OnOffChip } from "@/components/skins/on-off-chip";
import { nextMatchSkinsOn } from "@/lib/next-match-skins";
import { HOT_SWAP_TOGGLE_ID } from "@/lib/squads/hot-swap-toggle";
import { usePersistedStore } from "@/lib/store";

export const SwapSettingsButton = ({ hasSkins }: { hasSkins: boolean }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const swapsOn = usePersistedStore(nextMatchSkinsOn);

  return (
    <HintAnchor
      eligible={hasSkins && !swapsOn}
      hintId='wardrobe'
      onShowMe={() => setOpen(true)}>
      <div>
        <Popover onOpenChange={setOpen} open={open}>
          <PopoverTrigger asChild>
            <Button
              className='gap-2 px-3 aria-expanded:border-primary'
              icon={<ArrowLeftRight className='text-muted-foreground' />}
              variant='outline'>
              {t("wardrobe.switch.title")}
              <OnOffChip on={swapsOn}>
                {t(swapsOn ? "skins.on" : "skins.off")}
              </OnOffChip>
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align='end'
            aria-label={t("wardrobe.switch.title")}
            className='max-h-[var(--radix-popover-content-available-height)] w-[400px] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl p-4 shadow-xl'
            collisionPadding={16}
            onOpenAutoFocus={(event) => {
              const toggle = document.getElementById(HOT_SWAP_TOGGLE_ID);
              if (!toggle) return;
              event.preventDefault();
              toggle.focus();
            }}
            sideOffset={8}>
            <NextMatchSettings compact />
          </PopoverContent>
        </Popover>
      </div>
    </HintAnchor>
  );
};
