import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

const PADDING_CLASS = {
  none: "",
  compact: "p-[15px]",
  /** Pencil pads 18px inside a 1px stroke; the CSS border sits outside the padding. */
  regular: "p-[17px]",
  roomy: "p-[18px]",
} as const;

const BORDER_CLASS = {
  white: "border-white/[0.06]",
  foreground: "border-foreground/5",
} as const;

type SquadsCardProps = Omit<HTMLAttributes<HTMLElement>, "title"> & {
  as?: "section" | "div";
  padding?: keyof typeof PADDING_CLASS;
  border?: keyof typeof BORDER_CLASS;
  /** Lays the content out as a column with 12px gaps. */
  stacked?: boolean;
  /** An uppercase label above the content. */
  heading?: ReactNode;
};

export const SquadsCard = ({
  as: Tag = "section",
  padding = "none",
  border = "white",
  stacked = false,
  heading,
  className,
  children,
  ...props
}: SquadsCardProps) => (
  <Tag
    className={cn(
      stacked && "flex flex-col gap-3",
      "rounded-xl border bg-card",
      BORDER_CLASS[border],
      PADDING_CLASS[padding],
      className,
    )}
    {...props}>
    {heading && (
      <h4 className='px-4 pt-3 pb-[11px] font-bold text-[11px] text-muted-foreground uppercase leading-[14px] tracking-[1px]'>
        {heading}
      </h4>
    )}
    {children}
  </Tag>
);
