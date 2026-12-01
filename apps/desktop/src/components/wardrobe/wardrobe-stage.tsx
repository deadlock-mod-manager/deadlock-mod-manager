import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { NSFWBlur } from "@/components/mod-browsing/nsfw-blur";
import { useHeroArt } from "@/hooks/use-hero-art";
import { useNSFWBlur } from "@/hooks/use-nsfw-blur";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { getModCoverImage } from "@/lib/mods/mod-images";
import type { WardrobeSkin } from "@/lib/squads/wardrobe";
import { cn } from "@/lib/utils";

/** A hero's look: one of their skins, or null for the default look. */
type Look = { key: string; mod: WardrobeSkin | null };

const lookOf = (mod: WardrobeSkin | null): Look => ({
  key: mod?.remoteId ?? "default",
  mod,
});

const LookImage = ({
  hero,
  mod,
}: {
  hero: string;
  mod: WardrobeSkin | null;
}) => {
  const { t } = useTranslation();
  const { backdrop } = useHeroArt(hero);
  const { shouldBlur, handleNSFWToggle, nsfwSettings } = useNSFWBlur(mod);
  const image = mod ? getModCoverImage(mod) : backdrop;
  if (!image) {
    return (
      <div className='flex h-full w-full items-center justify-center bg-muted text-muted-foreground text-sm'>
        {mod ? t("mods.noPreviewAvailable") : t("skins.default")}
      </div>
    );
  }
  return (
    <NSFWBlur
      blurStrength={nsfwSettings.blurStrength}
      className='h-full w-full overflow-hidden'
      disableBlur={nsfwSettings.disableBlur}
      isNSFW={shouldBlur}
      onToggleVisibility={handleNSFWToggle}>
      <img
        alt=''
        className='h-full w-full object-cover'
        decoding='async'
        src={image}
      />
    </NSFWBlur>
  );
};

/**
 * The look the hero wears from the next match. A new pick settles in over the
 * one it replaces and the frame glows once; with reduced motion it just swaps.
 */
const StageLook = ({ hero, look }: { hero: string; look: Look }) => {
  const reducedMotion = usePrefersReducedMotion();
  const [shown, setShown] = useState(look);
  const [leaving, setLeaving] = useState<Look | null>(null);
  // Outlives `leaving`: the glow runs longer than the swap.
  const [landed, setLanded] = useState(false);
  if (shown.key !== look.key || shown.mod !== look.mod) {
    const animate = !reducedMotion && shown.key !== look.key;
    setLeaving(animate ? shown : null);
    setLanded(animate);
    setShown(look);
  }

  return (
    <div
      className={cn(
        "relative aspect-[16/10] w-full overflow-hidden rounded-lg border border-border/60 bg-muted shadow-[0_18px_40px_-20px_rgb(0_0_0/0.8)]",
        landed && "party-chip-land",
      )}
      key={shown.key}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) setLanded(false);
      }}>
      {leaving && (
        <div aria-hidden='true' className='absolute inset-0'>
          <LookImage hero={hero} mod={leaving.mod} />
        </div>
      )}
      <div
        className={cn("absolute inset-0", leaving && "wardrobe-swap-in")}
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget) setLeaving(null);
        }}>
        <LookImage hero={hero} mod={shown.mod} />
      </div>
    </div>
  );
};

interface WardrobeStageProps {
  hero: string;
  /** What the hero wears from the next match. */
  selected: WardrobeSkin | null;
  /** The name of what the game started with, when the pick differs from it. */
  wearingNow: string | null;
  status: ReactNode;
}

export const WardrobeStage = ({
  hero,
  selected,
  wearingNow,
  status,
}: WardrobeStageProps) => {
  const { t } = useTranslation();
  const { portrait, backdrop } = useHeroArt(hero);
  const selectedName = selected?.name ?? t("skins.default");

  return (
    <section
      aria-label={hero}
      className='@container relative flex min-h-[200px] shrink-0 overflow-hidden rounded-xl border bg-gradient-to-r from-card via-card to-background'>
      {backdrop && (
        <div
          aria-hidden='true'
          className='pointer-events-none absolute inset-0 bg-[length:72%_auto] bg-[position:right_-2%_top_30%] bg-no-repeat opacity-40 [mask-image:linear-gradient(to_left,#000_25%,transparent_85%)]'
          style={{ backgroundImage: `url(${backdrop})` }}
        />
      )}
      <div className='relative hidden w-[150px] shrink-0 overflow-hidden [mask-image:linear-gradient(to_bottom,#000_75%,transparent)] @lg:block'>
        {portrait ? (
          <img
            alt=''
            className='-translate-x-1/2 absolute top-2 left-1/2 w-[176px] max-w-none'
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
      <div className='relative flex min-w-0 flex-1 flex-col justify-center gap-2 py-5 pr-4 pl-5 @lg:pl-1.5'>
        <h3 className='truncate font-bold font-primary text-[40px] leading-[0.95]'>
          {hero}
        </h3>
        <p className='flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm'>
          <span className='text-muted-foreground'>
            {wearingNow === null
              ? t("wardrobe.wearing")
              : t("wardrobe.fromNextMatch")}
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
      <div className='relative hidden w-[300px] shrink-0 items-center p-4 @2xl:flex'>
        <StageLook hero={hero} key={hero} look={lookOf(selected)} />
      </div>
    </section>
  );
};
