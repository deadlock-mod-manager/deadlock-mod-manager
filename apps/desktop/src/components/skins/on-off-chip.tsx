import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const OnOffChip = ({
  on,
  children,
}: {
  on: boolean;
  children: ReactNode;
}) => (
  <span
    className={cn(
      "rounded-full px-2 py-0.5 font-semibold text-[11px] leading-4 tabular-nums",
      on
        ? "bg-secondary-foreground/15 text-secondary-foreground"
        : "bg-muted text-muted-foreground",
    )}>
    {children}
  </span>
);
