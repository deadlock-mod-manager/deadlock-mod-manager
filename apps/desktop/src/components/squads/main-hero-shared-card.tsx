import { TShirtIcon, XIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { WardrobeLookImage } from "@/components/wardrobe/wardrobe-look-image";
import {
  heroTier,
  type MainRoster,
  setHeroTier,
} from "@/lib/squads/main-priorities";
import type { WardrobeSkin } from "@/lib/squads/wardrobe";
import { cn } from "@/lib/utils";
import { MainHeroTierPill } from "./main-hero-tier-pill";

type MainHeroSharedCardProps = {
  hero: string;
  roster: MainRoster;
  onChange: (roster: MainRoster) => void;
  /** What the hero wears; null is the default look. */
  skin: WardrobeSkin | null;
  onChangeSkin: (hero: string) => void;
};

/** A main hero with the skin the squad gets on it. */
export const MainHeroSharedCard = ({
  hero,
  roster,
  onChange,
  skin,
  onChangeSkin,
}: MainHeroSharedCardProps) => {
  const { t } = useTranslation();
  const tier = heroTier(roster.priorities, hero);

  return (
    <li
      className={cn(
        "relative flex h-[280px] w-[200px] shrink-0 flex-col justify-between overflow-hidden rounded-[14px] border-2 bg-muted",
        tier === "top" && "border-[hsl(var(--main-tier-top))]",
        tier === "high" && "border-[hsl(var(--main-tier-priority))]",
        tier === "default" && "border-white/20",
      )}>
      <WardrobeLookImage
        className='absolute inset-0'
        defaultArt='card'
        hero={hero}
        mod={skin}
      />
      <div className='relative flex items-start justify-between p-2.5'>
        <MainHeroTierPill hero={hero} onChange={onChange} roster={roster} />
        <button
          aria-label={t("squads.redesign.heroes.mains.remove", { hero })}
          className='flex size-7 items-center justify-center rounded-md bg-[rgb(11_10_9/0.8)] text-foreground transition-colors hover:bg-[rgb(11_10_9/0.95)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
          onClick={() => onChange(setHeroTier(roster, hero, null))}
          title={t("squads.redesign.heroes.mains.remove", { hero })}
          type='button'>
          <XIcon aria-hidden className='size-3.5' weight='bold' />
        </button>
      </div>
      <div className='relative flex flex-col items-start gap-2 bg-[linear-gradient(180deg,rgb(11_10_9/0)_0%,rgb(11_10_9/0.95)_55%)] px-3 pt-9 pb-3'>
        <div className='flex w-full min-w-0 flex-col gap-2'>
          <h4 className='truncate font-extrabold text-[17px] text-foreground leading-[22px]'>
            {hero}
          </h4>
          <p className='truncate text-[#CFC8BC] text-xs leading-4'>
            {skin?.name ?? t("squads.redesign.heroes.mains.defaultLook")}
          </p>
        </div>
        <button
          aria-label={t("squads.redesign.heroes.mains.changeInWardrobeLabel", {
            hero,
          })}
          className='flex items-center gap-1.5 rounded-lg bg-white/[0.12] px-2.5 py-1.5 font-semibold text-foreground text-xs leading-4 transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
          onClick={() => onChangeSkin(hero)}
          type='button'>
          <TShirtIcon aria-hidden className='size-3.5' />
          {t("squads.redesign.heroes.mains.changeInWardrobe")}
        </button>
      </div>
    </li>
  );
};
