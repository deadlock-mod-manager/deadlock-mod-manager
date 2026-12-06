import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type SquadsSetupCardRowProps = {
  id: string;
  title: string;
  description: string;
  control: ReactNode;
  divided?: boolean;
};

/** The control is labelled by `${id}-title` and described by `${id}-description`. */
export const SquadsSetupCardRow = ({
  id,
  title,
  description,
  control,
  divided = true,
}: SquadsSetupCardRowProps) => (
  <div
    className={cn(
      "flex items-center gap-6",
      divided ? "border-b py-[18px]" : "pt-[18px] pb-3",
    )}>
    <div className='flex min-w-0 flex-1 flex-col gap-1'>
      <p className='font-semibold text-sm leading-[17px]' id={`${id}-title`}>
        {title}
      </p>
      <p
        className='text-[13px] text-muted-foreground leading-[1.45]'
        id={`${id}-description`}>
        {description}
      </p>
    </div>
    {control}
  </div>
);
