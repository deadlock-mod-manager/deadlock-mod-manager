import type { ReactNode } from "react";

export const MemberRowPill = ({ children }: { children: ReactNode }) => (
  <span className='shrink-0 whitespace-nowrap rounded-full bg-foreground/5 px-2 py-0.5 font-semibold text-[11px] text-muted-foreground'>
    {children}
  </span>
);
