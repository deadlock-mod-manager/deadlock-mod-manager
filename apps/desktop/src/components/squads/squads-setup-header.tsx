import { useTranslation } from "react-i18next";

export const SquadsSetupHeader = ({ name }: { name: string }) => {
  const { t } = useTranslation();
  return (
    <div className='flex flex-col gap-1'>
      <h1 className='font-bold text-[26px] leading-[31px]'>
        {t("squads.page.title")}
      </h1>
      <p className='text-muted-foreground text-sm leading-[17px]'>
        {t("squads.onboarding.setup.subtitle", { name })}
      </p>
    </div>
  );
};
