import {
  MapTrifoldIcon,
  MusicNotesIcon,
  PackageIcon,
} from "@phosphor-icons/react";
import { heroCardImage } from "@/lib/foundry-default-skins";
import type { LocalMod } from "@/types/mods";

export const ModIdentity = ({ mod }: { mod: LocalMod }) => {
  const hero = mod.heroOverride || mod.detectedHero;
  const art = hero && heroCardImage(hero);
  const Icon = mod.isMap
    ? MapTrifoldIcon
    : mod.isAudio || mod.detectedContent === "sound"
      ? MusicNotesIcon
      : PackageIcon;
  return (
    <span className='flex min-w-0 items-center gap-3'>
      <span className='flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground'>
        {art ? (
          <img
            alt=''
            className='h-full w-full object-cover object-[center_30%]'
            src={art}
            loading='lazy'
          />
        ) : (
          <Icon aria-hidden className='size-5' weight='duotone' />
        )}
      </span>
      <span className='truncate font-medium' title={mod.name}>
        {mod.name}
      </span>
    </span>
  );
};
