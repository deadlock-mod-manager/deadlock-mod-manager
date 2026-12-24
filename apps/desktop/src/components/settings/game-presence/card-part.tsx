import { cn } from "@deadlock-mods/ui/lib/utils";
import type { ReactNode } from "react";

interface CardPartProps {
  label: string;
  selected: boolean;
  onSelect: () => void;
  className?: string;
  children: ReactNode;
}

export const CardPart = ({
  label,
  selected,
  onSelect,
  className,
  children,
}: CardPartProps) => (
  <button
    aria-label={label}
    aria-pressed={selected}
    className={cn(
      "cursor-pointer text-left outline-none ring-1 ring-white/20 transition-shadow hover:ring-white/60 focus-visible:ring-2 focus-visible:ring-ring",
      selected && "ring-2 ring-primary hover:ring-primary",
      className,
    )}
    onClick={onSelect}
    title={label}
    type='button'>
    {children}
  </button>
);
