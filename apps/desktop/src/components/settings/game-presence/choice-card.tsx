import { cn } from "@deadlock-mods/ui/lib/utils";
import { CheckIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";

interface ChoiceCardProps {
  title: string;
  description: string;
  selected: boolean;
  onSelect: () => void;
  art?: ReactNode;
}

export const ChoiceCard = ({
  title,
  description,
  selected,
  onSelect,
  art,
}: ChoiceCardProps) => (
  <button
    aria-pressed={selected}
    className={cn(
      "flex w-full cursor-pointer min-h-14 items-center gap-3 rounded-lg border border-border/50 p-[7px] text-left outline-none transition-colors hover:border-border focus-visible:ring-2 focus-visible:ring-ring",
      selected && "border-primary bg-primary/10 hover:border-primary",
    )}
    onClick={onSelect}
    type='button'>
    {art && <span className='size-10 shrink-0 rounded-lg'>{art}</span>}
    <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
      <span className='font-semibold text-[13px] leading-[17px]'>{title}</span>
      <span className='truncate text-[11px] text-muted-foreground leading-[14px]'>
        {description}
      </span>
    </span>
    {selected && (
      <CheckIcon aria-hidden className='mr-1 size-4 shrink-0 text-primary' />
    )}
  </button>
);
