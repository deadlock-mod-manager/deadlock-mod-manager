import type { ReactNode } from "react";

interface WardrobeNoticeProps {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}

/** Why the hero's options cannot be used right now, and what to do about it. */
export const WardrobeNotice = ({
  icon,
  title,
  description,
  action,
}: WardrobeNoticeProps) => (
  <div className='flex flex-col items-start gap-3 rounded-xl border border-dashed p-4'>
    <div className='flex items-start gap-3'>
      <div className='flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-primary/10 text-primary [&_svg]:size-5'>
        {icon}
      </div>
      <div className='min-w-0 flex-1'>
        <p className='font-semibold text-sm'>{title}</p>
        <p className='mt-1 text-muted-foreground text-xs leading-[1.45]'>
          {description}
        </p>
      </div>
    </div>
    {action}
  </div>
);
