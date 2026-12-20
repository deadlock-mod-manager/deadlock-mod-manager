import { HeroIcon } from "@/components/heroes/hero-icon";

const SHOWN = 9;
const STAGGER_MS = 35;

/** The heroes the next launch rolls a skin for, dealt in like cards. */
export const RandomizerHeroStrip = ({ heroes }: { heroes: string[] }) => {
  const shown = heroes.slice(0, SHOWN);
  const rest = heroes.length - shown.length;

  return (
    <ul aria-hidden className='flex items-center -space-x-1.5'>
      {shown.map((hero, index) => (
        <li
          className='randomizer-deal'
          key={hero}
          style={{ animationDelay: `${index * STAGGER_MS}ms` }}
          title={hero}>
          <HeroIcon
            className='size-8 rounded-lg ring-2 ring-background'
            hero={hero}
          />
        </li>
      ))}
      {rest > 0 && (
        <li
          className='randomizer-deal flex size-8 items-center justify-center rounded-lg bg-muted font-medium text-muted-foreground text-xs tabular-nums ring-2 ring-background'
          style={{ animationDelay: `${shown.length * STAGGER_MS}ms` }}>
          +{rest}
        </li>
      )}
    </ul>
  );
};
