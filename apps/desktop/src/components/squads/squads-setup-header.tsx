import { useTranslation } from "react-i18next";
import PageHeading from "@/components/shared/page-heading";

export const SquadsSetupHeader = ({ name }: { name: string }) => {
  const { t } = useTranslation();
  return (
    <div className='flex flex-col gap-1'>
      <PageHeading className='leading-[31px]'>
        {t("squads.page.title")}
      </PageHeading>
      <p className='text-muted-foreground text-sm leading-[17px]'>
        {t("squads.onboarding.setup.subtitle", { name })}
      </p>
    </div>
  );
};
