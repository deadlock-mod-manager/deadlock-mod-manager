import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const PageHeading = ({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) => (
  <h1
    className={cn("font-bold font-heading text-2xl tracking-tight", className)}>
    {children}
  </h1>
);

export default PageHeading;
