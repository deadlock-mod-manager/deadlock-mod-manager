import { useTranslation } from "react-i18next";

export const SquadsIntroDownloadVisual = () => {
  const { t } = useTranslation();

  return (
    <div className='flex w-[300px] flex-col gap-2.5 rounded-[10px] border bg-foreground/[0.03] p-[13px]'>
      <div className='flex items-center gap-2.5'>
        <span className='flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary font-bold text-[11px]'>
          {t("squads.onboarding.intro.steps.downloadInitial")}
        </span>
        <div className='flex min-w-0 flex-col gap-px'>
          <span className='font-bold text-[11px] text-muted-foreground leading-[13px] tracking-[0.5px]'>
            {t("squads.onboarding.intro.steps.downloadWhere")}
          </span>
          <span className='font-semibold text-xs leading-[15px]'>
            {t("squads.onboarding.intro.steps.downloadWhat")}
          </span>
        </div>
      </div>
      <div className='h-1.5 rounded-[3px] bg-foreground/[0.06]'>
        <div className='h-full w-[190px] rounded-[3px] bg-primary' />
      </div>
      <span className='text-[11px] text-muted-foreground leading-[13px]'>
        {t("squads.onboarding.intro.steps.downloadProgress")}
      </span>
    </div>
  );
};
