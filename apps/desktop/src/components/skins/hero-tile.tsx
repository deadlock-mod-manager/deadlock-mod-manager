import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import { Shuffle, TriangleAlert } from "@deadlock-mods/ui/icons";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { useHeroSkinStatus } from "@/components/skins/hero-skin-status";
import type { HeroListEntry } from "@/components/skins/types";
import { WardrobePickedDot } from "@/components/wardrobe/wardrobe-picked-dot";
import { cn } from "@/lib/utils";

interface HeroTileProps {
  entry: HeroListEntry;
  isSelected: boolean;
  /** The search's first match, which Enter opens. */
  opensOnEnter: boolean;
  onSelect: (hero: string) => void;
}

const BADGE =
  "absolute -right-0.5 -bottom-0.5 flex size-4 items-center justify-center rounded-full bg-card";

export const HeroTile = ({
  entry,
  isSelected,
  opensOnEnter,
  onSelect,
}: HeroTileProps) => {
  const status = useHeroSkinStatus(entry);
  const modded = entry.modCount > 0;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          aria-current={isSelected ? "true" : undefined}
          className={cn(
            "group relative aspect-square rounded-lg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground",
            (isSelected || opensOnEnter) && "ring-offset-1 ring-offset-card",
            isSelected
              ? "ring-2 ring-primary"
              : opensOnEnter && "ring-1 ring-muted-foreground",
          )}
          onClick={() => onSelect(entry.hero)}
          type='button'>
          <HeroIcon
            className={cn(
              "size-full rounded-lg transition-[opacity,filter]",
              !modded &&
                !isSelected &&
                "opacity-40 grayscale group-hover:opacity-100 group-hover:grayscale-0",
            )}
            hero={entry.hero}
          />
          <span className='sr-only'>{entry.hero}</span>
          {modded && <span className='sr-only'>{status.text}</span>}
          {entry.pending && (
            <span className='absolute top-0.5 right-0.5 flex'>
              <WardrobePickedDot />
            </span>
          )}
          {status.kind === "conflict" && (
            <span className={cn(BADGE, "text-signal-poor")}>
              <TriangleAlert className='size-2.5' />
            </span>
          )}
          {status.kind === "randomized" && (
            <span className={cn(BADGE, "text-secondary-foreground")}>
              <Shuffle className='size-2.5' />
            </span>
          )}
          {modded && (
            <span
              className={cn(
                "absolute right-0.5 bottom-0.5 size-[7px] rounded-full bg-secondary-foreground ring-2 ring-card transition-[scale,opacity] duration-200 ease-dmm-smooth motion-reduce:scale-100",
                status.kind === "wearing" ? "delay-150" : "scale-0 opacity-0",
              )}
            />
          )}
        </button>
      </TooltipTrigger>
      <TooltipContent side='right'>
        <span className='block font-medium'>{entry.hero}</span>
        {modded && <span className='block opacity-80'>{status.text}</span>}
      </TooltipContent>
    </Tooltip>
  );
};
