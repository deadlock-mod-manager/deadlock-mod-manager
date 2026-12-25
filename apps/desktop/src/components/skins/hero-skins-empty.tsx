import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

export const HeroSkinsEmpty = ({
  hero,
  actions,
}: {
  hero: string;
  actions: ReactNode;
}) => {
  const { t } = useTranslation();
  return (
    <section className='flex flex-col items-center gap-4 rounded-xl bg-card px-6 py-16 text-center'>
      <div>
        <h2 className='font-semibold text-lg'>
          {t("skins.empty.title", { hero })}
        </h2>
        <p className='mt-1 text-muted-foreground text-sm'>
          {t("skins.empty.description")}
        </p>
      </div>
      {actions}
    </section>
  );
};
