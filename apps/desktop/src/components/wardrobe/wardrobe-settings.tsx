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
import { useTranslation } from "react-i18next";
import { AdvancedHotSwap } from "@/components/squads/advanced-hot-swap";

/** The next-match options from Squad settings, which need no squad or server. */
export const WardrobeSettings = () => {
  const { t } = useTranslation();
  const label = t("wardrobe.settings");

  return (
    // Modal: the Wardrobe's scroll lock would block wheel scrolling in a portaled panel.
    <Popover modal>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              aria-label={label}
              className='ml-auto size-8 shrink-0 text-muted-foreground hover:text-foreground'
              size='icon'
              variant='ghost'>
              <GearSixIcon aria-hidden />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      <PopoverContent
        align='end'
        aria-label={label}
        className='max-h-[min(70vh,560px)] w-[440px] overflow-y-auto px-5 pt-0 pb-4 motion-reduce:data-[state=closed]:animate-none motion-reduce:data-[state=open]:animate-none'>
        <AdvancedHotSwap />
      </PopoverContent>
    </Popover>
  );
};
