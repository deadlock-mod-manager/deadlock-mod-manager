import { useTranslation } from "react-i18next";
import { SquadsIntroDownloadVisual } from "./squads-intro-download-visual";
import { SquadsIntroLobbyVisual } from "./squads-intro-lobby-visual";
import { SquadsIntroMainsVisual } from "./squads-intro-mains-visual";
import { SquadsIntroStepCard } from "./squads-intro-step-card";

const TITLE_ID = "squads-intro-steps-title";

export const SquadsIntroSteps = () => {
  const { t } = useTranslation();

  return (
    <section aria-labelledby={TITLE_ID} className='flex flex-col gap-[18px]'>
      <div className='flex flex-col gap-1'>
        <p className='font-bold text-[11px] text-primary tracking-[1.5px]'>
          {t("squads.onboarding.intro.steps.eyebrow")}
        </p>
        <h3 className='font-bold text-[22px]' id={TITLE_ID}>
          {t("squads.onboarding.intro.steps.title")}
        </h3>
      </div>
      <ol className='grid gap-4 lg:grid-cols-3'>
        <SquadsIntroStepCard
          body={t("squads.onboarding.intro.steps.mainsBody")}
          number={1}
          title={t("squads.onboarding.intro.steps.mainsTitle")}
          visual={<SquadsIntroMainsVisual />}
        />
        <SquadsIntroStepCard
          body={t("squads.onboarding.intro.steps.downloadBody")}
          number={2}
          title={t("squads.onboarding.intro.steps.downloadTitle")}
          visual={<SquadsIntroDownloadVisual />}
        />
        <SquadsIntroStepCard
          body={t("squads.onboarding.intro.steps.lobbyBody")}
          number={3}
          title={t("squads.onboarding.intro.steps.lobbyTitle")}
          visual={<SquadsIntroLobbyVisual />}
        />
      </ol>
    </section>
  );
};
