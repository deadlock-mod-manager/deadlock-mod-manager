import { useTranslation } from "react-i18next";
import { heroCardImage, portraitHeroes } from "@/lib/foundry-default-skins";
import { usePersistedStore } from "@/lib/store";

const PORTRAITS = 3;

export const FriendsEmpty = () => {
  const { t } = useTranslation();
  const mains = usePersistedStore((state) => state.mainHeroes);

  return (
    <div className='flex flex-col items-center gap-2.5 rounded-xl border border-dashed px-5 py-6 text-center'>
      <div aria-hidden className='flex -space-x-3 pb-1'>
        {portraitHeroes(mains, PORTRAITS).map((hero, index) => (
          <img
            alt=''
            className='h-14 w-10 rounded-md border-2 border-background object-cover opacity-75 first:-rotate-6 last:rotate-6'
            key={hero}
            src={heroCardImage(hero)}
            style={{ zIndex: index === 1 ? 1 : 0 }}
          />
        ))}
      </div>
      <p className='font-semibold text-sm'>{t("friends.emptyTitle")}</p>
      <p className='max-w-[250px] text-muted-foreground text-xs leading-[1.45]'>
        {t("friends.emptyBody")}
      </p>
    </div>
  );
};
