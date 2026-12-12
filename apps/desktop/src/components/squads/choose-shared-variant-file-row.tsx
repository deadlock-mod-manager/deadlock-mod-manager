import type { ReactNode } from "react";
import { cn, formatSize } from "@/lib/utils";
import type { ModFile } from "@/types/mods";

export const ChooseSharedVariantFileRow = ({
  file,
  highlighted,
  control,
  htmlFor,
}: {
  file: ModFile;
  highlighted: boolean;
  control: ReactNode;
  htmlFor: string;
}) => (
  <label
    className={cn(
      "flex cursor-pointer items-center gap-2.5 rounded-lg border px-[11px] py-[9px]",
      highlighted
        ? "border-primary bg-[#EFE0BE0F]"
        : "border-border bg-background",
    )}
    htmlFor={htmlFor}>
    {control}
    <span className='min-w-0 flex-1 truncate font-semibold text-[13px] leading-[1.21]'>
      {file.name}
    </span>
    {file.size > 0 && (
      <span className='shrink-0 font-mono text-[11px] text-muted-foreground'>
        {formatSize(file.size)}
      </span>
    )}
  </label>
);
