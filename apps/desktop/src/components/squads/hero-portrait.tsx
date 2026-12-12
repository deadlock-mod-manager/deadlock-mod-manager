import { HeroIcon } from "@/components/heroes/hero-icon";
import { heroCardImage } from "@/lib/foundry-default-skins";

export const HeroPortrait = ({ hero }: { hero: string }) => {
  const card = heroCardImage(hero);
  return card ? (
    <img
      alt=''
      className='absolute inset-0 h-full w-full object-cover object-top'
      decoding='async'
      loading='lazy'
      src={card}
    />
  ) : (
    <HeroIcon
      className='absolute inset-0 size-full rounded-none'
      hero={hero}
      variant='card'
    />
  );
};
