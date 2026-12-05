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
  if (heroes.length === 0) return null;
  const label = t("squads.member.mains", {
    heroes: heroes
      .map(({ hero, tier }) =>
        tier === "default"
          ? hero
          : t("squads.member.mainWithTier", {
              hero,
              tier: t(`squads.member.mainTier.${tier}`),
            }),
      )
      .join(", "),
  });

  return (
    <span
      aria-label={label}
      className='flex shrink-0 items-center gap-2.5 pl-1.5'
      role='img'
      title={label}>
      {heroes.map(({ hero, tier }) => (
        <span className='relative shrink-0' key={hero}>
          <HeroIcon className='size-4' hero={hero} />
          {tier !== "default" && <MainHeroTierBadge size='icon' tier={tier} />}
        </span>
      ))}
    </span>
  );
};
