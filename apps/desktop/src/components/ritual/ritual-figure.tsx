import { cn } from "@/lib/utils";
import { CountUp, Reveal } from "./ritual-motion";

/** A number counting up, with what it counts under it. */
export const RitualFigure = ({
  value,
  format,
  label,
  size = "md",
  delay = 0,
}: {
  value: number;
  format?: (value: number) => string;
  label: string;
  size?: "md" | "xl" | "giant";
  delay?: number;
}) => (
  <Reveal className='flex flex-col gap-1.5' delay={delay}>
    <span
      className={cn(
        "font-bold font-primary tabular-nums leading-[0.85]",
        size === "giant" && "text-[112px]",
        size === "xl" && "text-[64px]",
        size === "md" && "text-[34px]",
      )}>
      <CountUp delay={delay} format={format} value={value} />
    </span>
    <span className='text-[13px] text-[oklch(0.85_0.03_85/0.75)]'>{label}</span>
  </Reveal>
);

/** The page's headline, pulled in like a curtain. */
export const RitualHeading = ({
  children,
  delay = 100,
}: {
  children: string;
  delay?: number;
}) => (
  <Reveal delay={delay} kind='wipe'>
    <h2 className='font-bold font-primary text-[38px] leading-[0.92]'>
      {children}
    </h2>
  </Reveal>
);
