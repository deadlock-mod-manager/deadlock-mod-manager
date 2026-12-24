import { PackageIcon } from "@phosphor-icons/react";
import type { ModDto } from "@deadlock-mods/shared";
import type { CSSProperties } from "react";
import {
  ToastOutcomeBadge,
  type ToastOutcome,
} from "@/components/toasts/toast-outcome-badge";
import { useNSFWBlur } from "@/hooks/use-nsfw-blur";
import { getModCoverImage } from "@/lib/mods/mod-images";
import { cn } from "@/lib/utils";

interface ModToastCoverProps {
  mod: ModDto;
  /** How much of the mod is on, 0 to 1: grey is off and color is on, as in My Mods. */
  on: number;
  /** Where a finished cover starts its last move from. */
  from?: number;
  outcome?: ToastOutcome;
  className?: string;
  style?: CSSProperties;
}

/** A mod's cover in a toast's icon slot. Covers hidden by the NSFW settings stay hidden. */
export const ModToastCover = ({
  mod,
  on,
  from,
  outcome,
  className,
  style,
}: ModToastCoverProps) => {
  const { shouldBlur, nsfwSettings } = useNSFWBlur(mod);
  const image = getModCoverImage(mod);
  const visible = image && (!shouldBlur || nsfwSettings.disableBlur);
  const fill: CSSProperties & { "--on": number; "--from"?: number } = {
    ...style,
    "--on": on,
    "--from": from,
  };

  return (
    <span
      aria-hidden
      className={cn("mod-toast-cover", className)}
      data-filling={from === undefined && on > 0 && on < 1 ? "" : undefined}
      data-settled={from === undefined ? undefined : ""}
      data-toast-cover=''
      style={fill}>
      {visible ? (
        <>
          <img alt='' className='brightness-75 grayscale' src={image} />
          <img alt='' className='mod-toast-cover-color' src={image} />
        </>
      ) : (
        <span className='absolute inset-0 grid place-items-center rounded-lg bg-muted text-muted-foreground'>
          <PackageIcon />
        </span>
      )}
      {outcome && <ToastOutcomeBadge outcome={outcome} />}
    </span>
  );
};
