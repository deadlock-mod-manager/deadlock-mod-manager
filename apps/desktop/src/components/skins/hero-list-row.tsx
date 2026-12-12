import { useTranslation } from "react-i18next";
import { WardrobePickedDot } from "@/components/wardrobe/wardrobe-picked-dot";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { HeroListRowSubtitle } from "@/components/skins/hero-list-row-subtitle";
import { cn } from "@/lib/utils";

export interface HeroListEntry {
  hero: string;
  /** Skins, sounds and extras together: everything listed under the hero. */
  modCount: number;
  /** Names of the installed skins; empty while the hero wears the default. */
  wearing: string[];
  /** The skin is rolled on launch, so the row names no skin. */
  randomized: boolean;
  conflicted: boolean;
  pending?: boolean;
}

interface HeroListRowProps {
  entry: HeroListEntry;
  isSelected: boolean;
  onSelect: (hero: string) => void;
}

export const HeroListRow = ({
  entry,
  isSelected,
  onSelect,
}: HeroListRowProps) => {
  const { t } = useTranslation();
  const modded = entry.modCount > 0;

  return (
    <button
      aria-current={isSelected ? "true" : undefined}
      className={cn(
        "relative flex w-full min-w-0 items-center gap-2 rounded-md p-1.5 text-left transition-colors hover:bg-primary/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
        !modded && "py-1",
        isSelected &&
          "bg-primary/15 ring-1 ring-primary/40 ring-inset hover:bg-primary/20",
      )}
      onClick={() => onSelect(entry.hero)}
      title={entry.hero}
      type='button'>
      <HeroIcon
        className={cn(
          "h-[34px] w-[34px] rounded-lg",
          // Dim only the portrait so heroes without mods still read as
          // selectable rows.
          !modded && "mx-[3px] h-7 w-7 opacity-45 grayscale",
          !modded && isSelected && "opacity-100 grayscale-0",
        )}
        hero={entry.hero}
      />
      <div className='min-w-0 flex-1'>
        <div
          className={cn(
            "truncate font-medium text-sm",
            isSelected && "font-semibold text-primary",
            !modded && !isSelected && "font-normal text-muted-foreground",
          )}>
          {entry.hero}
        </div>
        {modded && (
          <div className='mt-px text-xs'>
            <HeroListRowSubtitle entry={entry} />
          </div>
        )}
      </div>
      {entry.pending && <WardrobePickedDot />}
      {modded && (
        <span className='shrink-0 px-1 text-muted-foreground text-xs tabular-nums'>
          <span className='sr-only'>
            {t("skins.modCount", { count: entry.modCount })}
          </span>
          <span aria-hidden='true'>{entry.modCount}</span>
        </span>
      )}
    </button>
  );
};
