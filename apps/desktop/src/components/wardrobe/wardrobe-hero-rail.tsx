import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { RailScrollArea } from "@/components/dashboard/rail-scroll-area";
import { HeroIcon } from "@/components/heroes/hero-icon";
import type { WardrobeHero } from "@/lib/squads/wardrobe";
import { cn } from "@/lib/utils";

interface WardrobeHeroRailProps {
  heroes: WardrobeHero[];
  selected: string | null;
  /** Heroes with a new look waiting for the next match. */
  picked: ReadonlySet<string>;
  onSelect: (hero: string) => void;
}

export const WardrobeHeroRail = ({
  heroes,
  selected,
  picked,
  onSelect,
}: WardrobeHeroRailProps) => {
  const { t } = useTranslation();
  const scrollerRef = useRef<HTMLDivElement>(null);

  return (
    <nav aria-label={t("wardrobe.heroes")}>
      <RailScrollArea className='gap-2 pt-1' scrollerRef={scrollerRef}>
        {heroes.map(({ hero, skinCount }) => {
          const isSelected = hero === selected;
          const isPicked = picked.has(hero);
          return (
            <button
              aria-pressed={isSelected}
              className={cn(
                "group relative w-[88px] shrink-0 overflow-hidden rounded-lg border border-border/30 transition-[border-color,box-shadow,opacity] duration-200 ease-dmm-smooth hover:border-primary/60",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                isSelected &&
                  "border-primary shadow-[0_10px_30px_-14px_hsl(var(--primary)/0.6)] ring-1 ring-primary",
                skinCount === 0 && !isSelected && "opacity-55",
              )}
              key={hero}
              onClick={() => onSelect(hero)}
              type='button'>
              <HeroIcon
                className={cn(
                  "h-28 w-full rounded-none [&_img]:object-cover [&_img]:object-top [&_img]:saturate-[.7] [&_img]:transition-[transform,filter] [&_img]:duration-300 [&_img]:ease-dmm-smooth group-hover:[&_img]:saturate-100 group-focus-visible:[&_img]:saturate-100 motion-safe:group-hover:[&_img]:scale-[1.06]",
                  isSelected &&
                    "[&_img]:saturate-100 motion-safe:[&_img]:scale-[1.06]",
                )}
                hero={hero}
                variant='card'
              />
              {isPicked && (
                <span
                  className='absolute top-1.5 right-1.5 size-2.5 rounded-full bg-primary shadow-[0_0_0_2px_hsl(var(--background)),0_0_10px_hsl(var(--primary)/0.8)]'
                  role='img'
                  aria-label={t("wardrobe.picked")}
                  title={t("wardrobe.picked")}
                />
              )}
              <span className='absolute inset-x-0 bottom-0 flex flex-col bg-gradient-to-t from-background via-background/75 to-transparent px-2 pt-6 pb-1.5 text-left'>
                <span
                  className={cn(
                    "truncate font-semibold text-xs transition-colors group-hover:text-primary",
                    isSelected && "text-primary",
                  )}>
                  {hero}
                </span>
                <span className='truncate text-[10px] text-muted-foreground'>
                  {skinCount > 0
                    ? t("wardrobe.skinCount", { count: skinCount })
                    : t("wardrobe.noSkins")}
                </span>
              </span>
            </button>
          );
        })}
      </RailScrollArea>
    </nav>
  );
};
