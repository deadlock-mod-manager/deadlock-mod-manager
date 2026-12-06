import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type SquadsBannerProps = {
  icon: ReactNode;
  title: string;
  body: string;
  /** Beside the text, for a single way forward. */
  action?: ReactNode;
  /** Under the text, for several. */
  actions?: ReactNode;
};

export const SquadsBanner = ({
  icon,
  title,
  body,
  action,
  actions,
}: SquadsBannerProps) => (
  <div
    className={cn(
      "flex gap-3 rounded-xl border border-[rgb(var(--squad-warning)/0.25)] bg-[rgb(var(--squad-warning)/0.07)] px-[13px] py-[11px]",
      actions ? "items-start" : "items-center",
    )}
    role='alert'>
    <span
      aria-hidden
      className='flex shrink-0 text-[rgb(var(--squad-warning))] [&_svg]:size-[18px]'>
      {icon}
    </span>
    <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
      <p className='font-bold text-[13px] leading-[1.2]'>{title}</p>
      <p className='text-muted-foreground text-xs leading-[1.45]'>{body}</p>
      {actions && <div className='flex flex-wrap gap-2 pt-1.5'>{actions}</div>}
    </div>
    {action && <div className='shrink-0'>{action}</div>}
  </div>
);
