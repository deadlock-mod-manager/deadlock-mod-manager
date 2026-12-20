import { HeroIcon } from "@/components/heroes/hero-icon";

export const SquadsSetupCardMains = ({
  heroes,
  emptyLabel,
}: {
  heroes: readonly string[];
  emptyLabel: string;
}) => (
  <div className='flex flex-wrap gap-2 border-b pb-[18px]'>
    {heroes.length === 0 ? (
      <p className='text-[13px] text-muted-foreground'>{emptyLabel}</p>
    ) : (
      heroes.map((hero) => (
        <span
          className='flex items-center gap-2 rounded-lg border bg-foreground/[0.06] py-[5px] pr-[11px] pl-[5px] font-semibold text-[13px] leading-4'
          key={hero}>
          <HeroIcon
            className='h-[34px] w-[26px] rounded-[6px]'
            hero={hero}
            variant='card'
          />
          {hero}
        </span>
      ))
    )}
  </div>
);
