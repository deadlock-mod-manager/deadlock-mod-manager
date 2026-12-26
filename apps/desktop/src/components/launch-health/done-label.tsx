import { CheckIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";

export const DoneLabel = ({ children }: { children: ReactNode }) => (
  <span className='flex items-center gap-1 text-muted-foreground text-xs'>
    <CheckIcon className='size-3.5' weight='bold' />
    {children}
  </span>
);
