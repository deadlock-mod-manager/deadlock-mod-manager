import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { SQUAD_TONE_CLASS } from "./squad-tone-classes";

const TONE_CLASS = {
  default: "bg-primary/[0.078] text-primary",
  danger: "bg-[rgb(var(--squad-danger)/0.094)] text-[rgb(var(--squad-danger))]",
  primary: SQUAD_TONE_CLASS.primary,
  pending: SQUAD_TONE_CLASS.pending,
} as const;

type SquadDialogIconTone = keyof typeof TONE_CLASS;

type SquadDialogIconProps = {
  children: ReactNode;
  tone?: SquadDialogIconTone;
};

export const SquadDialogIcon = ({
  children,
  tone = "default",
}: SquadDialogIconProps) => (
  <span
    aria-hidden
    className={cn(
      "flex size-8 shrink-0 items-center justify-center rounded-[9px] [&_svg]:size-4",
      TONE_CLASS[tone],
    )}>
    {children}
  </span>
);
