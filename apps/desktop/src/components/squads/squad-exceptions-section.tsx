import type { ReactNode } from "react";

export const SquadExceptionsSection = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) => (
  <section className='flex flex-col gap-0.5 px-[15px] pt-3 pb-1 last-of-type:pb-[3px]'>
    <h3 className='font-bold text-[#A39C90] text-[11px] uppercase leading-[14px] tracking-[1px]'>
      {title}
    </h3>
    <ul className='flex flex-col gap-0.5'>{children}</ul>
  </section>
);
