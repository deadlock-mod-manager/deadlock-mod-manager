type SquadButtonVariant = "plain" | "primary" | "outline" | "ghost" | "danger";

export type SquadButtonSize =
  | "card"
  | "prompt"
  | "skin"
  | "line"
  | "row"
  | "state"
  | "offer"
  | "banner"
  | "advanced";

const VARIANT_CLASS = {
  plain: "",
  primary: "font-semibold shadow-none",
  outline: "font-semibold shadow-none",
  ghost: "font-normal text-muted-foreground",
  danger:
    "bg-[rgb(var(--squad-danger))] font-semibold text-[#1A0B0B] shadow-none hover:bg-[rgb(var(--squad-danger)/0.9)]",
} as const satisfies Record<SquadButtonVariant, string>;

type SizeClass = {
  /** Shared by every variant of the size. */
  base: string;
  /** The outline border counts toward its width, so outline takes 1px less side padding than filled. */
  variants: Partial<Record<SquadButtonVariant, string>>;
};

const SIZE_CLASS = {
  card: { base: "h-[34px] rounded-[8px] px-3.5 text-[13px]", variants: {} },
  prompt: {
    base: "rounded-[8px] text-[13px] leading-[1.21]",
    variants: {
      primary: "h-[34px] px-3.5",
      danger: "h-[34px] px-3.5",
      outline: "h-[34px] px-[13px]",
      ghost: "h-[30px] px-2.5",
    },
  },
  skin: {
    base: "text-[13px]",
    variants: {
      primary: "h-8 px-3.5",
      outline: "h-8 px-[13px]",
      ghost: "h-auto px-2.5 py-1.5",
    },
  },
  line: {
    base: "text-xs",
    variants: { primary: "h-8 px-3.5", outline: "h-8 px-[13px]" },
  },
  row: {
    base: "h-8 rounded-[8px] text-xs",
    variants: {
      primary: "px-3.5 leading-[1.33]",
      outline: "px-[13px] leading-4",
    },
  },
  state: {
    base: "h-8 rounded-[8px] text-[13px] leading-4",
    variants: { primary: "px-3.5", outline: "px-[13px]" },
  },
  offer: {
    base: "h-[33px] rounded-[8px] text-[13px] leading-[17px]",
    variants: { primary: "px-[14px]", outline: "px-[13px]" },
  },
  banner: {
    base: "px-3.5",
    variants: { outline: "text-[13px]" },
  },
  advanced: {
    base: "h-auto gap-2 rounded-[8px] px-[13px] py-[7px] text-[13px] leading-[1.2]",
    variants: {},
  },
} as const satisfies Record<SquadButtonSize, SizeClass>;

type SquadButtonOptions = {
  size: SquadButtonSize;
  variant: SquadButtonVariant;
};

/** Button boxes of the Squads screens, from the Pencil Button components. */
export const squadButtonVariants = ({ size, variant }: SquadButtonOptions) => {
  const { base, variants }: SizeClass = SIZE_CLASS[size];
  return [base, variants[variant], VARIANT_CLASS[variant]]
    .filter(Boolean)
    .join(" ");
};
