import { Shuffle } from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { HeroIcon } from "@/components/heroes/hero-icon";
import type { HeroListEntry } from "@/components/skins/types";
import { WardrobePickedDot } from "@/components/wardrobe/wardrobe-picked-dot";
import { heroSkinsPath } from "@/lib/hero-skins-path";
import { RANDOMIZER_MIN_POOL } from "@/lib/mods/skin-randomizer";

export const HeroTile = ({ entry }: { entry: HeroListEntry }) => {
  const { t } = useTranslation();
  const { hero, shuffle, wearing, pending } = entry;

  return (
    <Link
      className='flex h-[72px] min-w-0 items-center gap-3 rounded-lg bg-card px-3 transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-foreground focus-visible:outline-offset-2'
      to={heroSkinsPath(hero)}>
      <span className='relative shrink-0'>
        <HeroIcon className='size-12 rounded-lg' hero={hero} />
        {pending && (
          <span className='absolute top-0 right-0 flex'>
            <WardrobePickedDot />
          </span>
        )}
      </span>
      <span className='min-w-0'>
        <span className='block truncate font-semibold text-sm'>{hero}</span>
        {shuffle && !shuffle.paused ? (
          <span className='mt-0.5 flex items-center gap-1 text-secondary-foreground text-xs'>
            <Shuffle className='size-3 shrink-0' />
            <span className='truncate'>
              {shuffle.count < RANDOMIZER_MIN_POOL
                ? t("skins.tile.tooFew")
                : t("skins.tile.shuffles", { count: shuffle.count })}
            </span>
          </span>
        ) : (
          <span className='mt-0.5 block truncate text-muted-foreground text-xs'>
            {shuffle
              ? t("skins.tile.paused")
              : wearing.length > 1
                ? t("skins.tile.several", { count: wearing.length })
                : (wearing[0] ?? t("skins.default"))}
          </span>
        )}
      </span>
    </Link>
  );
};
