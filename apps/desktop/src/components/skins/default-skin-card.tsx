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
  const backdrop = art.backdrop;

  return (
    <SkinCardShell
      {...state}
      media={
        <div className='relative h-full w-full bg-card'>
          {backdrop && (
            <img
              alt=''
              className='absolute inset-0 h-full w-full object-cover object-[85%_30%] opacity-50'
              decoding='async'
              loading='lazy'
              src={backdrop}
            />
          )}
          {portrait ? (
            <img
              alt=''
              className='relative mx-auto h-full w-auto pt-1'
              decoding='async'
              loading='lazy'
              src={portrait}
            />
          ) : (
            <div className='relative flex h-full items-center justify-center text-muted-foreground'>
              {t("skins.default")}
            </div>
          )}
        </div>
      }>
      <div className='min-w-0 flex-1'>
        <div className='truncate font-medium text-sm'>{t("skins.default")}</div>
        <div className='truncate text-muted-foreground text-xs'>
          {t("skins.defaultDescription")}
        </div>
      </div>
    </SkinCardShell>
  );
};
