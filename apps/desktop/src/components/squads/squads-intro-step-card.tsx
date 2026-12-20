import type { ReactNode } from "react";

type SquadsIntroStepCardProps = {
  number: number;
  title: string;
  body: string;
  visual: ReactNode;
};

export const SquadsIntroStepCard = ({
  number,
  title,
  body,
  visual,
}: SquadsIntroStepCardProps) => (
  <li className='relative flex h-[330px] flex-col overflow-hidden rounded-[14px] bg-foreground/[0.03] after:pointer-events-none after:absolute after:inset-0 after:rounded-[14px] after:border after:border-white/[0.06]'>
    <div
      aria-hidden
      className='flex h-[200px] shrink-0 items-center justify-center bg-background-dark p-[18px]'>
      {visual}
    </div>
    <div className='flex flex-col gap-1.5 p-[18px]'>
      <h4 className='flex items-center gap-2.5 font-bold text-[15px] leading-[18px]'>
        <span className='flex size-[22px] items-center justify-center rounded-full bg-primary font-extrabold text-[11px] text-primary-foreground'>
          {number}
        </span>
        {title}
      </h4>
      <p className='text-[13px] text-muted-foreground leading-[1.45]'>{body}</p>
    </div>
  </li>
);
