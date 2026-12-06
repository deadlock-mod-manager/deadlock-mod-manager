import { Progress } from "@deadlock-mods/ui/components/progress";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { SQUAD_TONE_CLASS } from "./squad-tone-classes";

type MemberReceptionLineProps = {
  tone: keyof typeof SQUAD_TONE_CLASS;
  icon: ReactNode;
  title: string;
  line: string;
  detail?: string;
  /** Download percent, shown as a thin bar under the line. */
  progress?: number;
  actions?: ReactNode;
};

export const MemberReceptionLine = ({
  tone,
  icon,
  title,
  line,
  detail,
  progress,
  actions,
}: MemberReceptionLineProps) => (
  <li className='flex items-center gap-3 py-3'>
    <span
      aria-hidden
      className={cn(
        "flex size-[30px] shrink-0 items-center justify-center rounded-lg [&_svg]:size-[15px]",
        SQUAD_TONE_CLASS[tone],
      )}>
      {icon}
    </span>
    <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
      <p className='font-bold text-[13px] leading-[1.21]'>{title}</p>
      <p className='break-words text-muted-foreground text-xs leading-[1.45]'>
        {line}
      </p>
      {detail && (
        <p className='break-words text-muted-foreground text-xs leading-[1.45]'>
          {detail}
        </p>
      )}
      {progress !== undefined && (
        <Progress
          aria-label={title}
          className='h-1 w-60 max-w-full rounded-full bg-white/[0.14] [&>div]:duration-200 [&>div]:ease-out'
          value={progress}
        />
      )}
    </div>
    {actions && (
      <div className='flex shrink-0 items-center gap-3'>{actions}</div>
    )}
  </li>
);
