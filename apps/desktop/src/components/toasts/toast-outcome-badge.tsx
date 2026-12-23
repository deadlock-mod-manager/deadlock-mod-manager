import {
  CheckCircleIcon,
  WarningCircleIcon,
  WarningIcon,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

export type ToastOutcome = "success" | "error" | "warning";

const BADGES = {
  success: { icon: CheckCircleIcon, className: "text-signal-good" },
  error: { icon: WarningCircleIcon, className: "text-signal-poor" },
  warning: { icon: WarningIcon, className: "text-signal-fair" },
} as const;

export const ToastOutcomeBadge = ({ outcome }: { outcome: ToastOutcome }) => {
  const { icon: Icon, className } = BADGES[outcome];
  return (
    <span
      className={cn(
        "absolute -right-1.5 -bottom-1.5 z-10 grid size-5 place-items-center rounded-full bg-[--toast-bg] [&_svg]:!size-4",
        className,
      )}>
      <Icon weight={outcome === "success" ? "regular" : "fill"} />
    </span>
  );
};
