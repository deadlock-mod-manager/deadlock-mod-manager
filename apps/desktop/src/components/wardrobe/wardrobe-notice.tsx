import type { ReactNode } from "react";

interface WardrobeNoticeProps {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}

/** Why the wardrobe cannot be used right now, and what to do about it. */
export const WardrobeNotice = ({
  icon,
  title,
  description,
  action,
}: WardrobeNoticeProps) => (
  <div className='flex flex-col items-start gap-4 rounded-xl border border-dashed p-6 sm:flex-row sm:items-center'>
    <div className='flex size-12 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary'>
      {icon}
    </div>
    <div className='min-w-0 flex-1'>
      <p className='font-semibold text-base'>{title}</p>
      <p className='mt-1 max-w-[560px] text-muted-foreground text-sm leading-relaxed'>
        {description}
      </p>
    </div>
    {action}
  </div>
);
