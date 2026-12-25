import { useTranslation } from "react-i18next";
import { ModCover } from "@/components/my-mods/conflicts/mod-cover";
import { useHeroArt } from "@/hooks/use-hero-art";
import { heroCardImage } from "@/lib/foundry-default-skins";
import type { RandomizerOutcome } from "@/lib/mods/skin-randomizer";
import { cn } from "@/lib/utils";
import type { LocalMod } from "@/types/mods";

const SHOWN = 4;
const THUMB = "h-8 w-[52px] shrink-0 rounded";

const DefaultThumb = ({ hero }: { hero: string }) => {
  const { portrait } = useHeroArt(hero);
  const image = heroCardImage(hero) ?? portrait;
  return image ? (
    <img
      alt=''
      className={cn(THUMB, "bg-muted object-cover object-[50%_15%]")}
      decoding='async'
      loading='lazy'
      src={image}
    />
  ) : (
    <span className={cn(THUMB, "bg-muted")} />
  );
};

/** The skins a hero can get in Shuffle; null is its default look. */
export const ShuffleThumbs = ({
  hero,
  pool,
  active,
}: {
  hero: string;
  pool: readonly RandomizerOutcome<LocalMod>[];
  /** False shows what turning the hero on would add. */
  active: boolean;
}) => {
  const { t } = useTranslation();
  const rest = pool.length - SHOWN;
  const names = pool.map((mod) => mod?.name ?? t("skins.default")).join(", ");

  return (
    <div
      aria-label={names}
      className={cn("flex shrink-0 gap-1", !active && "opacity-40")}
      role='img'
      title={names}>
      {pool
        .slice(0, SHOWN)
        .map((mod) =>
          mod ? (
            <ModCover className={THUMB} key={mod.remoteId} mod={mod} />
          ) : (
            <DefaultThumb hero={hero} key='default' />
          ),
        )}
      {rest > 0 && (
        <span className='flex h-8 w-7 items-center justify-center rounded bg-muted font-medium text-muted-foreground text-xs tabular-nums'>
          +{rest}
        </span>
      )}
    </div>
  );
};
