import { useTranslation } from "react-i18next";
import {
  type SkinCardLook,
  SkinCardShell,
  type SkinCardState,
} from "@/components/skins/skin-card-shell";
import { useHeroArt } from "@/hooks/use-hero-art";
import { heroCardImage } from "@/lib/foundry-default-skins";

interface DefaultSkinCardProps extends SkinCardState, SkinCardLook {
  hero: string;
  onWear: () => void;
  onTogglePool?: () => void;
}

export const DefaultSkinCard = ({ hero, ...state }: DefaultSkinCardProps) => {
  const { t } = useTranslation();
  const art = useHeroArt(hero);
  const portrait = heroCardImage(hero) ?? art.portrait;
  const { backdrop, wordmark } = art;

  return (
    <SkinCardShell
      {...state}
      description={
        <div className='truncate'>{t("skins.defaultDescription")}</div>
      }
      media={
        <div className='relative h-full w-full overflow-hidden bg-card'>
          {backdrop && (
            <img
              alt=''
              className='absolute inset-0 h-full w-full -scale-x-100 object-cover object-[100%_30%]'
              decoding='async'
              loading='lazy'
              src={backdrop}
            />
          )}
          {portrait ? (
            <img
              alt=''
              className='absolute right-[-4%] bottom-0 h-[125%] w-auto max-w-none [mask-image:linear-gradient(to_left,black_78%,transparent)]'
              decoding='async'
              loading='lazy'
              src={portrait}
            />
          ) : (
            <div className='relative flex h-full items-center justify-center text-muted-foreground'>
              {t("skins.default")}
            </div>
          )}
          {wordmark && (
            <>
              <div className='absolute inset-0 bg-gradient-to-tr from-black/60 via-transparent to-transparent' />
              <img
                alt=''
                className='absolute bottom-3 left-3 h-[34%] w-2/5 object-contain object-left-bottom'
                decoding='async'
                loading='lazy'
                src={wordmark}
              />
            </>
          )}
        </div>
      }
      title={t("skins.default")}
    />
  );
};
