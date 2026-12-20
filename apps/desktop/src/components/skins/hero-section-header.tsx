import type { ReactNode } from "react";

interface HeroSectionHeaderProps {
  title: string;
  hint?: string;
  action?: ReactNode;
}

export const HeroSectionHeader = ({
  title,
  hint,
  action,
}: HeroSectionHeaderProps) => (
  <div className='flex flex-wrap items-start justify-between gap-x-3 gap-y-1'>
    <div className='min-w-0 flex-1 basis-40'>
      <h3 className='font-semibold text-base leading-7'>{title}</h3>
      {hint && <p className='text-muted-foreground text-xs'>{hint}</p>}
    </div>
    {action}
  </div>
);
