import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { AdvancedRowVariant } from "./advanced-row-types";

const VARIANT_CLASSES = {
  default: {
    root: "py-3",
    line: "gap-4",
    text: "gap-0.5",
    title: "text-[13px] font-semibold",
  },
  feature: {
    root: "py-4",
    line: "gap-3.5",
    text: "gap-[3px]",
    title: "text-sm font-bold",
  },
  featureSub: {
    root: "py-3.5",
    line: "gap-3.5",
    text: "gap-[3px]",
    title: "text-[13px] font-semibold",
  },
} satisfies Record<
  AdvancedRowVariant,
  { root: string; line: string; text: string; title: string }
>;

type AdvancedRowProps = {
  title: string;
  badge?: ReactNode;
  description?: ReactNode;
  descriptionId?: string;
  indented?: boolean;
  snugDescription?: boolean;
  variant?: AdvancedRowVariant;
  divider?: boolean;
  control?: ReactNode;
  children?: ReactNode;
};

export const AdvancedRow = ({
  title,
  badge,
  description,
  descriptionId,
  indented = false,
  snugDescription = indented,
  variant = "default",
  divider = true,
  control,
  children,
}: AdvancedRowProps) => {
  const classes = VARIANT_CLASSES[variant];
  const feature = variant !== "default";

  return (
    <div
      className={cn(
        "flex flex-col gap-2.5 border-border",
        classes.root,
        divider && "border-b",
      )}>
      <div
        className={cn(
          "flex items-center",
          classes.line,
          indented && "pl-[18px]",
        )}>
        {indented && (
          <span
            aria-hidden
            className='h-9 w-0.5 shrink-0 self-center rounded-full bg-white/10'
          />
        )}
        <div className={cn("flex min-w-0 flex-1 flex-col", classes.text)}>
          <div className='flex items-center gap-2'>
            <p
              className={cn(
                classes.title,
                indented && !feature ? "leading-[1.45]" : "leading-[1.2]",
              )}>
              {title}
            </p>
            {badge}
          </div>
          {description && (
            <p
              className={cn(
                "text-muted-foreground text-xs",
                snugDescription && !feature
                  ? "leading-[1.36]"
                  : "leading-[1.45]",
              )}
              id={descriptionId}>
              {description}
            </p>
          )}
        </div>
        {control && (
          <div className='flex shrink-0 items-center gap-2'>{control}</div>
        )}
      </div>
      {children}
    </div>
  );
};
