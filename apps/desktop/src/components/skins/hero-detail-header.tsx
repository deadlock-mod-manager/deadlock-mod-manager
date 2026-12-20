import { useState } from "react";
import { HeroIcon } from "@/components/heroes/hero-icon";
import {
  HeroSkinStatus,
  useHeroSkinStatus,
} from "@/components/skins/hero-skin-status";
import type { HeroListEntry } from "@/components/skins/types";
import { cn } from "@/lib/utils";

export const HeroDetailHeader = ({ entry }: { entry: HeroListEntry }) => {
  const status = useHeroSkinStatus(entry);
  const { text } = status;
  // Counts changes since mount so the line animates on a swap, not on arrival.
  const [shown, setShown] = useState({ text, swaps: 0 });
  if (shown.text !== text) {
    setShown({ text, swaps: shown.swaps + 1 });
  }

  return (
    <header className='flex items-center gap-3'>
      <HeroIcon className='size-10 rounded-lg' hero={entry.hero} />
      <div className='min-w-0'>
        <h2 className='truncate font-semibold text-lg leading-6'>
          {entry.hero}
        </h2>
        <div
          className={cn(
            "text-xs",
            shown.swaps > 0 &&
              "fade-in-0 slide-in-from-bottom-1 animate-in duration-200 motion-reduce:animate-none",
          )}
          key={shown.swaps}>
          <HeroSkinStatus {...status} />
        </div>
      </div>
    </header>
  );
};
