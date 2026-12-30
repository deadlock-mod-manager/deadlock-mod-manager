import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface HintLineProps {
  icon: ReactNode;
  title: string;
  detail: string;
  tone?: "shuffle" | "warning";
  action?: ReactNode;
}

/** What a click on the skins below does, or why it does something else for now. */
export const HintLine = ({
  icon,
  title,
  detail,
  tone,
  action,
}: HintLineProps) => (
  <div className='flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 text-sm'>
    <span
      className={cn(
        "text-muted-foreground [&_svg]:size-4",
        tone === "shuffle" && "text-secondary-foreground",
        tone === "warning" && "text-amber-600 dark:text-amber-400",
      )}>
      {icon}
    </span>
    <span className='font-semibold'>{title}</span>
    <span className='flex-1 text-muted-foreground'>{detail}</span>
    {action}
  </div>
);
