import { TShirtIcon } from "@phosphor-icons/react";
import { useMod } from "@/hooks/use-mod";
import { cn } from "@/lib/utils";
import { SquadPickThumb } from "./squad-pick-thumb";

const SIZE = {
  banner: { box: "size-11 rounded-lg", icon: "size-5" },
  toast: { box: "size-[52px] rounded-[8px]", icon: "h-5 w-5" },
} as const;

type OfferThumbProps = {
  remoteId: string;
  size: keyof typeof SIZE;
};

/** The offered mod's picture, a shirt until it loads. */
export const OfferThumb = ({ remoteId, size }: OfferThumbProps) => {
  const { mod } = useMod(remoteId);
  const { box, icon } = SIZE[size];

  if (mod) return <SquadPickThumb className={box} mod={mod} />;

  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center bg-muted text-muted-foreground",
        box,
      )}>
      <TShirtIcon className={icon} />
    </span>
  );
};
