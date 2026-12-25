import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@deadlock-mods/ui/components/tooltip";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { TierIcon } from "../tier-icon";
import type { ShownTier } from "@/lib/performance/scale";

export const TierLabel = ({ tier }: { tier: ShownTier }) => {
  const { t } = useTranslation();
  return (
    <span className='inline-flex items-center gap-1.5 font-semibold text-primary text-xs uppercase tracking-wide'>
      <TierIcon tier={tier} />
      {t(`performance.tiers.${tier}.label`)}
    </span>
  );
};

const CHIP_TONES = {
  default: "border-border bg-muted/30 text-muted-foreground",
  quiet: "border-transparent text-muted-foreground/70",
  warning: "border-amber-500/25 bg-amber-500/5 text-amber-400",
  success: "border-emerald-500/25 bg-emerald-500/10 text-emerald-400",
} as const;

export const Chip = ({
  children,
  icon,
  tone = "default",
  tooltip,
}: {
  children: ReactNode;
  icon?: ReactNode;
  tone?: keyof typeof CHIP_TONES;
  tooltip?: string;
}) => {
  const chip = (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] leading-4 [&_svg]:size-3 [&_svg]:shrink-0",
        CHIP_TONES[tone],
        tooltip && "cursor-help",
      )}
      tabIndex={tooltip ? 0 : undefined}>
      {icon}
      {children}
    </span>
  );
  if (!tooltip) return chip;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{chip}</TooltipTrigger>
      <TooltipContent className='max-w-xs leading-relaxed'>
        {tooltip}
      </TooltipContent>
    </Tooltip>
  );
};
