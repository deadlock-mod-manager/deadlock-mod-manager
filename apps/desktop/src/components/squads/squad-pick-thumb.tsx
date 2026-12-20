import type { ModDto } from "@deadlock-mods/shared";
import NSFWBlur from "@/components/mod-browsing/nsfw-blur";
import { useNSFWBlur } from "@/hooks/use-nsfw-blur";
import { getModCoverImage } from "@/lib/mods/mod-images";
import { cn } from "@/lib/utils";

export const SquadPickThumb = ({
  mod,
  className,
}: {
  mod: ModDto;
  className: string;
}) => {
  const { shouldBlur, nsfwSettings } = useNSFWBlur(mod);
  const coverImage = getModCoverImage(mod);
  const frame = cn("shrink-0 overflow-hidden rounded-md bg-muted", className);
  if (!coverImage) return <div aria-hidden className={frame} />;

  return (
    <NSFWBlur
      blurStrength={nsfwSettings.blurStrength}
      className={frame}
      disableBlur={nsfwSettings.disableBlur}
      isNSFW={shouldBlur}
      showControls={false}>
      <img
        alt=''
        className='h-full w-full object-cover'
        decoding='async'
        loading='lazy'
        src={coverImage}
      />
    </NSFWBlur>
  );
};
