import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@deadlock-mods/ui/components/dropdown-menu";
import { CaretDownIcon, CheckIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { MainHeroTierBadge } from "@/components/squads/main-hero-tier-badge";
import type { MemberMain } from "@/lib/squads/member-mains";
import type { WardrobeHero } from "@/lib/squads/wardrobe";
import { cn } from "@/lib/utils";
import { WardrobePickedDot } from "./wardrobe-picked-dot";

interface WardrobeHeroRailProps {
  heroes: WardrobeHero[];
  /** The user's main heroes, in tier order. */
  mains: readonly MemberMain[];
  selected: string | null;
  /** Heroes with a new look waiting for the next match. */
  picked: ReadonlySet<string>;
  onSelect: (hero: string) => void;
}

/** The main heroes as chips, every other hero in a menu. */
export const WardrobeHeroRail = ({
  heroes,
  mains,
  selected,
  picked,
  onSelect,
}: WardrobeHeroRailProps) => {
  const { t } = useTranslation();
  const others = heroes.filter(
    ({ hero }) => !mains.some((main) => main.hero === hero),
  );
  const otherSelected = others.some(({ hero }) => hero === selected);

  return (
    <nav
      aria-label={t("wardrobe.heroes")}
      className='flex flex-wrap items-center gap-2.5 border-b px-6 pt-3.5 pb-[13px]'>
      {mains.length > 0 && (
        <span className='font-bold text-[#A39C90] text-[11px] uppercase leading-[14px] tracking-[1px]'>
          {t("squads.redesign.heroes.wardrobe.mainHeroes")}
        </span>
      )}
      {mains.map(({ hero, tier }) => {
        const isSelected = hero === selected;
        return (
          <button
            aria-pressed={isSelected}
            className={cn(
              "flex items-center gap-2 rounded-[10px] border py-[3px] pr-[9px] pl-[3px] text-left transition-colors hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              isSelected && "border-primary bg-primary/10",
            )}
            key={hero}
            onClick={() => onSelect(hero)}
            type='button'>
            <HeroIcon
              className='h-10 w-[30px] rounded-md [&_img]:object-cover [&_img]:object-top'
              hero={hero}
              variant='card'
            />
            <span className='flex flex-col gap-px'>
              <span className='font-semibold text-foreground text-xs leading-4'>
                {hero}
              </span>
              <span className='flex items-center gap-[5px] text-[#CFC8BC] text-[11px] leading-[14px]'>
                {tier !== "default" && (
                  <MainHeroTierBadge size='menu' tier={tier} />
                )}
                {t(`squads.redesign.heroes.mains.tier.${tier}`)}
              </span>
            </span>
            {picked.has(hero) && <WardrobePickedDot />}
          </button>
        );
      })}
      {mains.length > 0 && others.length > 0 && (
        <span aria-hidden className='h-7 w-px bg-border' />
      )}
      {others.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className={cn(
                "flex items-center gap-1.5 rounded-lg border px-[9px] py-[5px] font-semibold text-foreground text-xs leading-4 transition-colors hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:border-primary/60",
                otherSelected && "border-primary bg-primary/10",
              )}
              type='button'>
              {otherSelected
                ? selected
                : mains.length > 0
                  ? t("squads.redesign.heroes.wardrobe.otherHeroes")
                  : t("squads.redesign.heroes.wardrobe.allHeroes")}
              {others.some(({ hero }) => picked.has(hero)) && (
                <WardrobePickedDot />
              )}
              <CaretDownIcon
                aria-hidden
                className='size-3 text-muted-foreground'
              />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align='start'
            className='max-h-[min(24rem,60vh)] min-w-56 overflow-y-auto'>
            {others.map(({ hero, skinCount }) => (
              <DropdownMenuItem
                className='gap-2'
                key={hero}
                onSelect={() => onSelect(hero)}>
                <HeroIcon className='size-6' hero={hero} />
                <span className='flex min-w-0 flex-1 flex-col'>
                  <span className='truncate text-sm'>{hero}</span>
                  <span className='text-[11px] text-muted-foreground'>
                    {skinCount > 0
                      ? t("wardrobe.skinCount", { count: skinCount })
                      : t("wardrobe.noSkins")}
                  </span>
                </span>
                {picked.has(hero) && <WardrobePickedDot />}
                {hero === selected && (
                  <CheckIcon aria-hidden className='size-3.5' weight='bold' />
                )}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </nav>
  );
};
