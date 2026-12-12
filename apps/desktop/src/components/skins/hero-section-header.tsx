import type { ReactNode } from "react";

interface HeroSectionHeaderProps {
  title: string;
  /** Omitted for sections whose size says nothing, such as store picks. */
  count?: number;
  hint: string;
  action?: ReactNode;
}

export const HeroSectionHeader = ({
  title,
  count,
  hint,
  action,
}: HeroSectionHeaderProps) => (
  <div className='flex flex-wrap items-center justify-between gap-x-3 gap-y-1'>
    <div className='min-w-0 flex-1 basis-40'>
      <h3 className='flex items-center gap-2 font-semibold text-base'>
        {title}
        {count !== undefined && (
          <span className='font-medium text-muted-foreground text-sm tabular-nums'>
            {count}
          </span>
        )}
      </h3>
      <p className='mt-0.5 text-muted-foreground text-xs'>{hint}</p>
    </div>
    {action}
  </div>
);
