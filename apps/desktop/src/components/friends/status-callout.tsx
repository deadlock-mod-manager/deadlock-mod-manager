import { Info } from "@deadlock-mods/ui/icons";
import type { ReactNode } from "react";

export const StatusCallout = ({ children }: { children: ReactNode }) => (
  <div className='flex gap-2.5 rounded-lg border bg-foreground/[0.03] p-3'>
    <Info aria-hidden className='mt-px size-4 shrink-0 text-muted-foreground' />
    <div className='flex min-w-0 flex-col items-start gap-2 text-muted-foreground text-xs leading-[1.45]'>
      {children}
    </div>
  </div>
);
