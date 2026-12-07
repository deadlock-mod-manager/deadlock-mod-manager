import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { useHeroArt } from "@/hooks/use-hero-art";
import { heroCardImage } from "@/lib/foundry-default-skins";
import type { PickTiming, WardrobeSkin } from "@/lib/squads/wardrobe";
import { cn } from "@/lib/utils";

const NEXT_KEYS = {
  nextMatch: "wardrobe.fromNextMatch",
  hideout: "wardrobe.fromHideout",
  close: "wardrobe.fromClose",
  later: "wardrobe.fromLater",
} satisfies Record<PickTiming, string>;

interface WardrobeHeroBannerProps {
  hero: string;
  /** What the hero wears from the next match. */
  selected: WardrobeSkin | null;
  /** The name of what the game started with, when the pick differs from it. */
  wearingNow: string | null;
  /** When the pick shows, while it differs from what the hero wears. */
  timing: PickTiming;
  skinCount: number;
  status: ReactNode;
}

/** The hero's name over their art, what they wear and when a new pick shows. */
export const WardrobeHeroBanner = ({
  hero,
  selected,
  wearingNow,
  timing,
  skinCount,
  status,
}: WardrobeHeroBannerProps) => {
  const { t } = useTranslation();
  const art = useHeroArt(hero);
  const portrait = heroCardImage(hero) ?? art.portrait;
  const { backdrop } = art;
  const selectedName = selected?.name ?? t("skins.default");

  return (
    <section
      aria-label={hero}
      className='relative flex min-h-[150px] shrink-0 overflow-hidden rounded-xl border bg-gradient-to-r from-card via-card to-background'>
      {backdrop && (
        <div
          aria-hidden='true'
          className='pointer-events-none absolute inset-0 bg-[length:72%_auto] bg-[position:right_-2%_top_30%] bg-no-repeat opacity-40 [mask-image:linear-gradient(to_left,#000_25%,transparent_85%)]'
          style={{ backgroundImage: `url(${backdrop})` }}
        />
      )}
      <div className='relative w-[130px] shrink-0 overflow-hidden [mask-image:linear-gradient(to_bottom,#000_75%,transparent)]'>
        {portrait ? (
          <img
            alt=''
            className='-translate-x-1/2 absolute top-2 left-1/2 w-[156px] max-w-none'
            decoding='async'
            src={portrait}
          />
        ) : (
          <HeroIcon
            className='absolute top-1/2 left-1/2 h-16 w-16 -translate-x-1/2 -translate-y-1/2 rounded-lg'
            hero={hero}
          />
        )}
      </div>
      <div className='relative flex min-w-0 flex-1 flex-col justify-center gap-1.5 py-4 pr-4 pl-1.5'>
        <div className='flex min-w-0 items-baseline gap-3'>
          <h3 className='truncate font-bold font-primary text-[40px] leading-[0.95]'>
            {hero}
          </h3>
          <span className='shrink-0 text-muted-foreground text-xs'>
            {t("squads.heroes.wardrobe.skinCount", { count: skinCount })}
          </span>
        </div>
        <p className='flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm'>
          <span className='text-muted-foreground'>
            {wearingNow === null ? t("wardrobe.wearing") : t(NEXT_KEYS[timing])}
          </span>
          <span
            className='truncate font-semibold text-foreground motion-safe:fade-in motion-safe:animate-in motion-safe:duration-300'
            key={selectedName}>
            {selectedName}
          </span>
        </p>
        {/* The line and the status keep their room, so a pick moves nothing. */}
        <p
          aria-hidden={wearingNow === null || undefined}
          className={cn(
            "flex min-h-4 min-w-0 items-baseline gap-2 text-muted-foreground text-xs",
            wearingNow === null && "invisible",
          )}>
          {wearingNow !== null && (
            <>
              {t("wardrobe.wearing")}
              <span className='truncate'>{wearingNow}</span>
            </>
          )}
        </p>
        <div aria-live='polite' className='min-h-[2.125rem]' role='status'>
          {status}
        </div>
      </div>
    </section>
  );
};
