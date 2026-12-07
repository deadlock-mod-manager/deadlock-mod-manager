import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { RailScrollArea } from "@/components/dashboard/rail-scroll-area";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { MainHeroTierBadge } from "@/components/squads/main-hero-tier-badge";
import { MainHeroTierMenu } from "@/components/squads/main-hero-tier-menu";
import type { MainHeroTier, MainRoster } from "@/lib/squads/main-priorities";
import type { MemberMain } from "@/lib/squads/member-mains";
import type { WardrobeHero } from "@/lib/squads/wardrobe";
import { cn } from "@/lib/utils";
import { WardrobePickedDot } from "./wardrobe-picked-dot";

interface WardrobeHeroRailProps {
  heroes: WardrobeHero[];
  /** The user's main heroes, in tier order; they lead the rail. */
  mains: readonly MemberMain[];
  selected: string | null;
  /** Heroes with a new look waiting for the next match. */
  picked: ReadonlySet<string>;
  onSelect: (hero: string) => void;
  /** A right click on a hero sets its tier in this roster. */
  roster: MainRoster;
  onRosterChange: (roster: MainRoster) => void;
}

type RailHeroProps = WardrobeHero & {
  tier: MainHeroTier | null;
  isSelected: boolean;
  isPicked: boolean;
  onSelect: (hero: string) => void;
};

const RailHero = ({
  hero,
  skinCount,
  tier,
  isSelected,
  isPicked,
  onSelect,
}: RailHeroProps) => {
  const { t } = useTranslation();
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
      onClick={() => onSelect(hero)}
      type='button'>
      <HeroIcon
        className={cn(
          "h-28 w-full rounded-none [&_img]:object-cover [&_img]:object-top [&_img]:saturate-[.7] [&_img]:transition-[transform,filter] [&_img]:duration-300 [&_img]:ease-dmm-smooth group-hover:[&_img]:saturate-100 group-focus-visible:[&_img]:saturate-100 motion-safe:group-hover:[&_img]:scale-[1.06]",
          isSelected && "[&_img]:saturate-100 motion-safe:[&_img]:scale-[1.06]",
        )}
        hero={hero}
        variant='card'
      />
      {tier && tier !== "default" && (
        <span className='absolute top-1.5 left-1.5'>
          <MainHeroTierBadge tier={tier} />
        </span>
      )}
      {isPicked && (
        <span className='absolute top-1.5 right-1.5'>
          <WardrobePickedDot />
        </span>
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
          {tier && tier !== "default"
            ? t(`squads.heroes.mains.tier.${tier}`)
            : skinCount > 0
              ? t("wardrobe.skinCount", { count: skinCount })
              : t("wardrobe.noSkins")}
        </span>
      </span>
    </button>
  );
};

/** Every hero as a portrait, the user's mains first with their tier. */
export const WardrobeHeroRail = ({
  heroes,
  mains,
  selected,
  picked,
  onSelect,
  roster,
  onRosterChange,
}: WardrobeHeroRailProps) => {
  const { t } = useTranslation();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const tiers = new Map(mains.map(({ hero, tier }) => [hero, tier]));
  const byHero = new Map(heroes.map((entry) => [entry.hero, entry]));
  const leading = mains.flatMap(({ hero }) => byHero.get(hero) ?? []);
  const others = heroes.filter(({ hero }) => !tiers.has(hero));
  const item = (entry: WardrobeHero) => (
    <MainHeroTierMenu
      hero={entry.hero}
      key={entry.hero}
      onChange={onRosterChange}
      openOn='contextmenu'
      roster={roster}>
      <div className='shrink-0'>
        <RailHero
          {...entry}
          isPicked={picked.has(entry.hero)}
          isSelected={entry.hero === selected}
          onSelect={onSelect}
          tier={tiers.get(entry.hero) ?? null}
        />
      </div>
    </MainHeroTierMenu>
  );

  return (
    <nav
      aria-label={t("wardrobe.heroes")}
      className='border-b px-6 pt-3.5 pb-3'>
      <RailScrollArea className='gap-2 pt-1' scrollerRef={scrollerRef}>
        {leading.map(item)}
        {leading.length > 0 && others.length > 0 && (
          <span
            aria-hidden
            className='mx-1 w-px shrink-0 self-stretch bg-border'
          />
        )}
        {others.map(item)}
      </RailScrollArea>
      <p className='mt-1.5 text-right text-[11px] text-muted-foreground'>
        {t("wardrobe.tierHint")}
      </p>
    </nav>
  );
};
