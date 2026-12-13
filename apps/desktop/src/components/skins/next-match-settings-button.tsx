import { Button } from "@deadlock-mods/ui/components/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@deadlock-mods/ui/components/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import { GearSixIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { HintAnchor } from "@/components/feature-hints/hint-anchor";
import { NextMatchSettings } from "@/components/settings/next-match-settings";
import { nextMatchSkinsSupported } from "@/lib/next-match-skins";
import { usePersistedStore } from "@/lib/store";

export const NextMatchSettingsButton = ({
  hasSkins,
}: {
  hasSkins: boolean;
}) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const enabled = usePersistedStore((state) => state.hotSwapEnabled);
  if (!nextMatchSkinsSupported()) return null;

  const label = t("wardrobe.settings");
  const handleOpenChange = (next: boolean) => {
    if (next) usePersistedStore.getState().markFeatureUsed("wardrobe");
    setOpen(next);
  };

  return (
    <Popover onOpenChange={handleOpenChange} open={open}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <HintAnchor
              eligible={hasSkins && !enabled}
              hintId='wardrobe'
              onShowMe={() => setOpen(true)}>
              <Button
                aria-label={label}
                className='-ml-2 size-8 text-muted-foreground aria-expanded:bg-accent aria-expanded:text-foreground [&_svg]:size-[18px]'
                size='icon'
                variant='ghost'>
                <GearSixIcon aria-hidden />
              </Button>
            </HintAnchor>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      <PopoverContent
        align='start'
        aria-label={label}
        className='max-h-[var(--radix-popover-content-available-height)] w-[460px] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl p-5 shadow-lg'
        collisionPadding={16}
        sideOffset={8}>
        <NextMatchSettings compact />
      </PopoverContent>
    </Popover>
  );
};
