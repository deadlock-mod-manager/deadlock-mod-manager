import { TShirtIcon } from "@phosphor-icons/react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { HeroIcon } from "@/components/heroes/hero-icon";
import type { MainHeroTier } from "@/lib/squads/main-priorities";
import { useWardrobeDialog } from "@/lib/wardrobe-dialog";
import { MainHeroTierBadge } from "./main-hero-tier-badge";

type SquadsYouCardMainProps = {
  hero: string;
  tier: MainHeroTier;
  /** Names of the skins friends get for this hero; empty when none is shared. */
  skins: readonly string[];
};

export const SquadsYouCardMain = ({
  hero,
  tier,
  skins,
}: SquadsYouCardMainProps) => {
  const { t } = useTranslation();
  const showPicker = useWardrobeDialog((state) => state.show);
  const descriptionId = useId();

  return (
    <li>
      <button
        aria-describedby={descriptionId}
        aria-haspopup='dialog'
        aria-label={t("squads.heroes.mains.changeSkinLabel", { hero })}
        className='group flex w-full items-center gap-2.5 rounded-md pr-2 text-left transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
        onClick={(event) => showPicker(event.currentTarget, hero)}
        title={t("squads.heroes.mains.changeSkin")}
        type='button'>
        <HeroIcon
          className='h-[38px] w-7 rounded-md border border-foreground/10'
          hero={hero}
          variant='card'
        />
        <span
          className='flex min-w-0 flex-1 flex-col gap-px'
          id={descriptionId}>
          <span className='flex min-w-0 items-center gap-1.5'>
            <span className='truncate font-semibold text-[13px]'>{hero}</span>
            <MainHeroTierBadge tier={tier} />
            {tier !== "default" && (
              <span className='shrink-0 font-medium text-[11px] text-foreground/80'>
                {t(`squads.home.tier.${tier}`)}
              </span>
            )}
          </span>
          <span className='truncate text-muted-foreground text-xs'>
            {skins.length > 0
              ? skins.join(", ")
              : t("squads.home.you.noSkinForHero")}
          </span>
        </span>
        <TShirtIcon
          aria-hidden
          className='size-4 shrink-0 text-muted-foreground group-hover:text-foreground'
        />
      </button>
    </li>
  );
};
