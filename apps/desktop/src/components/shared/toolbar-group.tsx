import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type ToolbarGroupProps = {
  children: ReactNode;
  className?: string;
};

export const ToolbarGroup = ({ children, className }: ToolbarGroupProps) => (
  <div
    className={cn(
      "flex h-9 items-center gap-0.5 rounded-lg border border-border/50 bg-secondary/40 p-0.5",
      className,
    )}>
    {children}
  </div>
);
