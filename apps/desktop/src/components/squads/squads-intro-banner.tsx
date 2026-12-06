import { UsersThreeIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { SquadsIntroHeroCard } from "./squads-intro-hero-card";
import { SquadsIntroSignIn } from "./squads-intro-sign-in";

const TITLE_ID = "squads-intro-title";

export const SquadsIntroBanner = () => {
  const { t } = useTranslation();

  return (
    <section
      aria-labelledby={TITLE_ID}
      className='relative isolate flex h-[440px] items-center gap-6 overflow-hidden rounded-2xl border border-primary/15 bg-[#14110F] p-[47px]'>
      <div
        aria-hidden
        className='absolute inset-0 -z-10 bg-[radial-gradient(ellipse_55%_75%_at_74%_45%,#EFE0BE40,transparent_70%),radial-gradient(ellipse_40%_55%_at_100%_100%,rgb(var(--squad-warning)/0.141),transparent_70%),radial-gradient(ellipse_35%_45%_at_52%_0%,#6FA8F514,transparent_70%)]'
      />
      <div
        aria-hidden
        className='absolute inset-0 -z-10 bg-[radial-gradient(#FFFFFF12_1px,transparent_1px)] bg-[length:18px_18px] [mask-image:linear-gradient(to_right,transparent_35%,black_85%)]'
      />
      <div className='relative z-10 flex min-w-0 flex-1 flex-col items-start gap-[18px]'>
        <span className='flex items-center gap-2 rounded-full bg-primary/[0.12] px-2.5 py-1 font-bold text-[11px] text-primary leading-[13px] tracking-[1.5px]'>
          <UsersThreeIcon aria-hidden className='size-3.5' />
          {t("squads.onboarding.intro.eyebrow")}
        </span>
        <h2 className='font-extrabold text-[44px] leading-[1.05]' id={TITLE_ID}>
          {t("squads.onboarding.intro.headline")}
        </h2>
        <p className='max-w-[460px] text-base text-foreground/90 leading-[1.45]'>
          {t("squads.onboarding.intro.lead")}
        </p>
        <div className='pt-2'>
          <SquadsIntroSignIn />
        </div>
        <p className='max-w-[460px] text-muted-foreground text-xs leading-[15px]'>
          {t("squads.onboarding.intro.finePrint")}
        </p>
      </div>
      <div
        aria-hidden
        className='relative hidden h-[370px] w-[600px] shrink-0 xl:block'>
        <SquadsIntroHeroCard
          hero='Infernus'
          owner={t("squads.onboarding.intro.cards.friendOne")}
          ownerInitial={t("squads.onboarding.intro.cards.friendOneInitial")}
          skin={t("squads.onboarding.intro.cards.infernusSkin")}
          style={{ left: -10, top: 80, transform: "rotate(-7deg)" }}
          yours={false}
        />
        <SquadsIntroHeroCard
          hero='Lady Geist'
          owner={t("squads.onboarding.intro.cards.friendTwo")}
          ownerInitial={t("squads.onboarding.intro.cards.friendTwoInitial")}
          skin={t("squads.onboarding.intro.cards.geistSkin")}
          style={{ left: 412, top: 62, transform: "rotate(5deg)" }}
          yours={false}
        />
        <SquadsIntroHeroCard
          hero='Haze'
          owner={t("squads.onboarding.intro.cards.yours")}
          ownerInitial={t("squads.onboarding.intro.cards.yoursInitial")}
          skin={t("squads.onboarding.intro.cards.hazeSkin")}
          style={{ left: 200, top: 16 }}
          yours
        />
        <p className='absolute top-[356px] left-[222px] font-semibold text-foreground/80 text-xs leading-[15px]'>
          {t("squads.onboarding.intro.cards.caption")}
        </p>
      </div>
    </section>
  );
};
