import { useTranslation } from "react-i18next";
import { HeroIcon } from "@/components/heroes/hero-icon";
import type { MainPriorities } from "@/lib/squads/main-priorities";
import { memberMains } from "@/lib/squads/member-mains";
import { MainHeroTierBadge } from "./main-hero-tier-badge";

type MemberMainsProps = {
  mains: readonly string[] | null | undefined;
  priorities: MainPriorities | null | undefined;
};

export const MemberMains = ({ mains, priorities }: MemberMainsProps) => {
  const { t } = useTranslation();
  const heroes = memberMains(mains, priorities);
  if (heroes.length === 0) {
    return (
      <p className='text-muted-foreground text-xs'>
        {t("squads.redesign.b.row.noMains")}
      </p>
    );
  }

  return (
    <ul className='flex flex-wrap gap-x-3 gap-y-2'>
      {heroes.map(({ hero, tier }) => (
        <li className='flex items-center gap-1.5' key={hero}>
          <HeroIcon
            className='h-8 w-6 rounded-[5px]'
            hero={hero}
            variant='card'
          />
          {tier !== "default" && (
            <>
              <MainHeroTierBadge size='menu' tier={tier} />
              <span className='sr-only'>
                {t(`squads.redesign.b.tier.${tier}`)}
              </span>
            </>
          )}
          <span className='font-semibold text-xs'>{hero}</span>
        </li>
      ))}
    </ul>
  );
};
