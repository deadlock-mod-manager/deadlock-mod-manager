import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import type { Icon as PhosphorIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";

export function StatusIndicator({
  icon: Icon,
  tooltip,
  label,
  className,
  to,
  onTooltipOpen,
}: {
  icon: PhosphorIcon;
  tooltip: ReactNode;
  label?: string;
  className?: string;
  to?: string;
  onTooltipOpen?: () => void;
}) {
  const icon = <Icon className={cn("h-3.5 w-3.5", className)} />;
  return (
    <Tooltip
      onOpenChange={(open) => {
        if (open) onTooltipOpen?.();
      }}>
      <TooltipTrigger asChild>
        {to ? (
          <Link
            aria-label={label}
            className='flex items-center justify-center p-0.5'
            to={to}>
            {icon}
          </Link>
        ) : (
          <div
            aria-label={label}
            className='flex cursor-default items-center justify-center p-0.5'
            role={label ? "img" : undefined}>
            {icon}
          </div>
        )}
      </TooltipTrigger>
      <TooltipContent side='top' sideOffset={8}>
        <div className='flex flex-col gap-0.5'>{tooltip}</div>
      </TooltipContent>
    </Tooltip>
  );
}
