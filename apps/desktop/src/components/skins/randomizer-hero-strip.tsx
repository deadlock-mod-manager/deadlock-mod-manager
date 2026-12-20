import { HeroIcon } from "@/components/heroes/hero-icon";

const SHOWN = 9;
const STAGGER_MS = 35;

/** The heroes the next launch rolls a skin for, dealt in like cards. */
export const RandomizerHeroStrip = ({ heroes }: { heroes: string[] }) => {
  const shown = heroes.slice(0, SHOWN);
  const rest = heroes.length - shown.length;

  return (
    <ul aria-hidden className='flex flex-wrap items-center gap-1'>
      {shown.map((hero, index) => (
        <li
          className='randomizer-deal'
          key={hero}
          style={{ animationDelay: `${index * STAGGER_MS}ms` }}
          title={hero}>
          <HeroIcon className='size-7 rounded-md bg-muted/60' hero={hero} />
        </li>
      ))}
      {rest > 0 && (
        <li
          className='randomizer-deal flex h-7 min-w-7 items-center justify-center rounded-md px-1 bg-muted font-medium text-muted-foreground text-xs tabular-nums'
          style={{ animationDelay: `${shown.length * STAGGER_MS}ms` }}>
          +{rest}
        </li>
      )}
    </ul>
  );
};
