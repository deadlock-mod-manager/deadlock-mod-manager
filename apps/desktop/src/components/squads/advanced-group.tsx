import type { ReactNode } from "react";

type AdvancedGroupProps = {
  id: string;
  title: string;
  description: string;
  children: ReactNode;
};

export const AdvancedGroup = ({
  id,
  title,
  description,
  children,
}: AdvancedGroupProps) => (
  <section aria-labelledby={id} className='flex flex-col gap-1'>
    <div className='flex flex-col gap-0.5 border-border/50 border-b pb-2'>
      <h3
        className='font-semibold text-muted-foreground text-xs uppercase tracking-wider'
        id={id}>
        {title}
      </h3>
      <p className='text-muted-foreground text-xs'>{description}</p>
    </div>
    <div className='flex flex-col divide-y divide-border/30 *:py-4'>
      {children}
    </div>
  </section>
);
