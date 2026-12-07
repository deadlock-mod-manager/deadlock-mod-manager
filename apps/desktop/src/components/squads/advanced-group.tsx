import type { ReactNode } from "react";

type AdvancedGroupProps = {
  id: string;
  title: string;
  children: ReactNode;
};

export const AdvancedGroup = ({ id, title, children }: AdvancedGroupProps) => (
  <section aria-labelledby={id} className='flex flex-col pt-4'>
    <h3
      className='font-bold text-[#A39C90] text-[11px] uppercase leading-[1.2] tracking-[1px]'
      id={id}>
      {title}
    </h3>
    {children}
  </section>
);
