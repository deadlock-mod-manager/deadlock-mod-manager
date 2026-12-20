import type { CSSProperties } from "react";
import { heroCardImage } from "@/lib/foundry-default-skins";
import { cn } from "@/lib/utils";

type SquadsIntroHeroCardProps = {
  hero: string;
  skin: string;
  owner: string;
  ownerInitial: string;
  yours: boolean;
  style: CSSProperties;
};

export const SquadsIntroHeroCard = ({
  hero,
  skin,
  owner,
  ownerInitial,
  yours,
  style,
}: SquadsIntroHeroCardProps) => (
  <div
    className={cn(
      "absolute flex h-[290px] w-[200px] flex-col justify-end overflow-hidden rounded-[14px] shadow-[0_18px_40px_#00000099]",
      yours ? "border-2 border-primary" : "border border-white/20",
    )}
    style={style}>
    <img
      alt=''
      className='absolute inset-0 size-full object-cover'
      src={heroCardImage(hero)}
    />
    <div className='relative flex flex-col items-start gap-1.5 bg-gradient-to-b from-transparent via-[#0E0C0B]/80 via-40% to-[#0E0C0B] px-3.5 pt-16 pb-3.5'>
      <span
        className={cn(
          "flex items-center gap-1.5 rounded-full py-[3px] pr-2 pl-1 font-bold text-[11px]",
          yours
            ? "bg-primary text-primary-foreground"
            : "bg-black/75 text-foreground",
        )}>
        <span
          className={cn(
            "flex size-[18px] items-center justify-center rounded-full",
            yours ? "bg-primary-foreground text-primary" : "bg-white/15",
          )}>
          {ownerInitial}
        </span>
        {owner}
      </span>
      <span className='font-extrabold text-lg leading-[22px]'>{hero}</span>
      <span className='text-foreground/80 text-xs leading-[15px]'>{skin}</span>
    </div>
  </div>
);
