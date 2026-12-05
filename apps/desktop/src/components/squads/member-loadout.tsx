import type { Loadout } from "@deadlock-mods/shared";
import { useTranslation } from "react-i18next";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { useModNames } from "@/lib/squads/use-mod-names";

type MemberLoadoutProps = {
  loadout: Loadout;
};

export const MemberLoadout = ({ loadout }: MemberLoadoutProps) => {
  const { t } = useTranslation();
  const heroes = loadout.heroes
    .map((hero) => ({
      heroKey: hero.heroKey,
      skins: hero.mods.filter((mod) => mod.submissionType !== "sound"),
    }))
    .filter((hero) => hero.skins.length > 0);
  const modName = useModNames(
    heroes.flatMap((hero) => hero.skins.map((mod) => mod.remoteId)),
  );

  if (heroes.length === 0) {
    return (
      <p className='text-muted-foreground text-sm'>
        {t("squads.member.noSkins")}
      </p>
    );
  }
  return (
    <ul className='flex flex-col gap-1'>
      {heroes.map((hero) => (
        <li className='flex items-center gap-1.5 text-sm' key={hero.heroKey}>
          <HeroIcon hero={hero.heroKey} />
          <span className='shrink-0 font-medium'>{hero.heroKey}</span>
          <span className='min-w-0 truncate text-muted-foreground'>
            {hero.skins
              .map(
                (mod) =>
                  modName(mod.remoteId) ?? t("squads.member.unknownSkin"),
              )
              .join(", ")}
          </span>
        </li>
      ))}
    </ul>
  );
};
