import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type SquadsStatusCardProps = {
  icon?: ReactNode;
  title: string;
  body?: ReactNode;
  actions?: ReactNode;
  role?: "alert" | "status";
  className?: string;
};

export const SquadsStatusCard = ({
  icon,
  title,
  body,
  actions,
  role,
  className,
}: SquadsStatusCardProps) => (
  <section
    className={cn(
      "flex flex-col gap-3 rounded-xl border border-white/[0.06] bg-card p-[18px]",
      className,
    )}
    role={role}>
    <div className='flex items-start gap-2.5'>
      {icon && (
        <span
          aria-hidden
          className='flex h-[19px] shrink-0 items-center [&_svg]:size-4'>
          {icon}
        </span>
      )}
      <div className='flex min-w-0 flex-col gap-1'>
        <p className='font-bold text-[13px]'>{title}</p>
        {body && (
          <p className='text-muted-foreground text-xs leading-[1.45]'>{body}</p>
        )}
      </div>
    </div>
    {actions && <div className='flex flex-wrap gap-2'>{actions}</div>}
  </section>
);
