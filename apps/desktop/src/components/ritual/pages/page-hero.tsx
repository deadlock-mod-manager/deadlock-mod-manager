import { useTranslation } from "react-i18next";
import { mainHero, type RitualStory } from "@/lib/ritual/story";
import { Beat, stagger } from "../ritual-motion";
import { SlamFigure } from "../text-columns";

const KICKER_MS = 150;
/** The name is the lead; the figures slam in once it has mostly arrived. */
const NAME_MS = 300;
const FIGURES_MS = NAME_MS + 400;

/** Walker: the hero played the most, named large over their art. */
export const PageHero = ({ story }: { story: RitualStory }) => {
  const { t } = useTranslation();
  const { ritual, heroesById } = story;
  const main = mainHero(ritual);
  if (!main) return null;
  const hero = heroesById.get(main.heroId);
  const share = Math.round((main.matches / ritual.matches) * 100);
  return (
    <div className='flex flex-1 flex-col justify-end gap-6'>
      <Beat as='p' className='text-[15px]' delay={KICKER_MS} role='support'>
        {t("ritual.hero.kicker", { share })}
      </Beat>
      <Beat delay={NAME_MS} role='lead'>
        <h2 className='break-words font-bold font-primary text-[76px] uppercase leading-[0.82]'>
          {hero?.name}
        </h2>
      </Beat>
      <div className='flex gap-7'>
        <SlamFigure
          delay={stagger(0, FIGURES_MS)}
          label={t("ritual.hero.matches")}
          value={main.matches}
        />
        <SlamFigure
          delay={stagger(1, FIGURES_MS)}
          format={(value) => `${Math.round(value)}%`}
          label={t("ritual.hero.winrate")}
          value={(main.wins / Math.max(1, main.scored)) * 100}
        />
      </div>
    </div>
  );
};
