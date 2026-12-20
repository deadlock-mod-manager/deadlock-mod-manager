import { cn } from "@deadlock-mods/ui/lib/utils";
import { useState } from "react";
import { isNativeSourceIcon } from "@/lib/mod-sources";
import { isHttpsUrl } from "@/lib/source-directory/utils";

interface SourceDirectoryIconProps {
  name: string;
  iconUrl: string | null;
  className?: string;
}

export const SourceDirectoryIcon = ({
  name,
  iconUrl,
  className,
}: SourceDirectoryIconProps) => {
  const [failed, setFailed] = useState(false);
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border/60 bg-muted/40 font-semibold text-foreground/80",
        className,
      )}>
      {iconUrl &&
      (isHttpsUrl(iconUrl) || isNativeSourceIcon(iconUrl)) &&
      !failed ? (
        <img
          alt=''
          className='size-full object-contain'
          referrerPolicy='no-referrer'
          src={iconUrl}
          onError={() => setFailed(true)}
        />
      ) : (
        name.trim().charAt(0).toUpperCase()
      )}
    </span>
  );
};
