import { useTranslation } from "react-i18next";
import { HeroIcon } from "@/components/heroes/hero-icon";
import type { MainHeroTier } from "@/lib/squads/main-priorities";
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

  return (
    <li className='flex items-center gap-2.5'>
      <HeroIcon
        className='h-[38px] w-7 rounded-md border border-foreground/10'
        hero={hero}
        variant='card'
      />
      <div className='flex min-w-0 flex-1 flex-col gap-px'>
        <div className='flex min-w-0 items-center gap-1.5'>
          <span className='truncate font-semibold text-[13px]'>{hero}</span>
          {tier !== "default" && (
            <>
              <MainHeroTierBadge size='menu' tier={tier} />
              <span className='shrink-0 font-medium text-[11px] text-foreground/80'>
                {t(`squads.redesign.b.tier.${tier}`)}
              </span>
            </>
          )}
        </div>
        <span className='truncate text-muted-foreground text-xs'>
          {skins.length > 0
            ? skins.join(", ")
            : t("squads.redesign.b.you.noSkinForHero")}
        </span>
      </div>
    </li>
  );
};
