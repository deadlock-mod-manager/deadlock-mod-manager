import { heroCardImage } from "@/lib/foundry-default-skins";
import { cn } from "@/lib/utils";

type SquadsIntroPortraitProps = {
  hero: string;
  highlighted: boolean;
  className?: string;
};

export const SquadsIntroPortrait = ({
  hero,
  highlighted,
  className,
}: SquadsIntroPortraitProps) => (
  <img
    alt=''
    className={cn(
      "rounded-lg object-cover",
      highlighted
        ? "border-2 border-primary"
        : "border border-white/[0.08] opacity-40",
      className,
    )}
    src={heroCardImage(hero)}
  />
);
