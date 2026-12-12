import { Button } from "@deadlock-mods/ui/components/button";
import {
  Layers,
  PackagePlus,
  Music,
  Plus,
  Shuffle,
} from "@deadlock-mods/ui/icons";
import { useTranslation } from "react-i18next";
import { HeroIcon } from "@/components/heroes/hero-icon";
import { SkinPickSummary } from "@/components/wardrobe/skin-pick-summary";
import type { SkinPicker } from "@/components/wardrobe/use-skin-picker";
import { heroCardImage } from "@/lib/foundry-default-skins";
import { WornSkinThumb } from "@/components/skins/worn-skin-thumb";
import { useHeroArt } from "@/hooks/use-hero-art";
import type { HeroModGroup } from "@/lib/mods/hero-mods";
import type { LocalMod } from "@/types/mods";

interface HeroBannerProps {
  hero: string;
  picker: SkinPicker | null;
  group: HeroModGroup<LocalMod>;
  /** Pool size while the randomizer rolls this hero's skin, otherwise null. */
  randomizedPoolSize: number | null;
  disabled: boolean;
  onAssignMod: () => void;
  onBrowseSkins: () => void;
}

export const HeroBanner = ({
  hero,
  picker,
  group,
  randomizedPoolSize,
  disabled,
  onAssignMod,
  onBrowseSkins,
}: HeroBannerProps) => {
  const { t } = useTranslation();
  const art = useHeroArt(hero);
  const portrait = heroCardImage(hero) ?? art.portrait;
  const backdrop = art.backdrop;
  const { skins, sounds, extras, activeSkins, activeSounds, activeExtras } =
    group;
  const worn = activeSkins[0];
  const wornName = worn
    ? activeSkins.map((mod) => mod.name).join(", ")
    : t("skins.default");

  return (
    <div className='relative overflow-hidden border-b bg-card [container:hero-banner/inline-size]'>
      {backdrop && (
        <div
          aria-hidden='true'
          className='pointer-events-none absolute inset-y-0 right-0 w-full max-w-[640px] bg-cover bg-center opacity-60 [mask-image:linear-gradient(to_left,black,transparent_72%)]'
          style={{ backgroundImage: `url(${backdrop})` }}
        />
      )}
      <div className='skins-portrait pointer-events-none absolute inset-y-0 right-[3%] w-[28%] max-w-[148px] items-end justify-center'>
        {portrait ? (
          <img
            alt=''
            className='h-[96%] max-h-52 w-full object-cover object-[50%_15%]'
            decoding='async'
            src={portrait}
          />
        ) : (
          <HeroIcon className='size-16 self-center rounded-lg' hero={hero} />
        )}
      </div>
      <div className='skins-hero-info relative flex min-h-40 flex-col justify-center gap-2 p-4'>
        <h2 className='break-words font-bold font-primary text-[clamp(32px,8cqw,48px)] leading-none'>
          {hero}
        </h2>
        {picker && !picker.concealRoll ? (
          <SkinPickSummary inline picker={picker} />
        ) : randomizedPoolSize !== null ? (
          <p className='flex min-w-0 items-center gap-2 font-medium text-secondary-foreground text-sm'>
            <Shuffle className='h-3.5 w-3.5 shrink-0' />
            <span>
              {t("skins.randomizer.heroActive", { count: randomizedPoolSize })}
            </span>
          </p>
        ) : (
          <p className='flex min-w-0 items-center gap-2 text-muted-foreground text-sm'>
            {t("skins.wearing")}
            {worn && <WornSkinThumb mod={worn} />}
            <span
              className='line-clamp-2 break-words font-medium text-foreground'
              title={wornName}>
              {wornName}
            </span>
          </p>
        )}
        {(sounds.length > 0 || extras.length > 0) && (
          <div className='flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground text-xs'>
            {sounds.length > 0 && (
              <span className='flex items-center gap-1.5'>
                <Music className='h-3.5 w-3.5' />
                {t("skins.soundsOn", {
                  active: activeSounds.length,
                  count: sounds.length,
                })}
              </span>
            )}
            {extras.length > 0 && (
              <span className='flex items-center gap-1.5'>
                <Layers className='h-3.5 w-3.5' />
                {t("skins.extrasOn", {
                  active: activeExtras.length,
                  count: extras.length,
                })}
              </span>
            )}
          </div>
        )}
        {(skins.length > 0 || picker?.hasSkins) && (
          <div className='mt-2 flex flex-wrap gap-2 [&>button]:px-2.5'>
            <Button
              disabled={disabled}
              icon={<Plus />}
              onClick={onBrowseSkins}
              size='sm'>
              {t("skins.browseSkins")}
            </Button>
            <Button
              disabled={disabled}
              icon={<PackagePlus />}
              onClick={onAssignMod}
              size='sm'
              variant='outline'>
              {t("skins.assignMod")}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};
