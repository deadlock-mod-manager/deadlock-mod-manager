import { cn } from "@/lib/utils";
import { Beat, CountUp } from "./ritual-motion";

/** When a text column's heading enters. */
export const HEADING_MS = 100;
/** When a page's headline number slams in, once the heading is moving. */
export const FIGURE_MS = 350;
/** The slam's impact: the number has landed at full opacity (60% of ritual-slam's 560ms). */
export const SLAM_IMPACT_MS = 336;
/** ritual-pop at full size, 65% of its 380ms: what lands with a pop lands on this beat. */
export const POP_PEAK_MS = 250;
/** The slam has fully settled. */
export const SLAM_SETTLE_MS = 560;

/** The page's heading, as support to the headline number under it. */
export const ColumnHeading = ({
  children,
  delay = HEADING_MS,
}: {
  children: string;
  delay?: number;
}) => (
  <Beat delay={delay} role='support'>
    <h2 className='font-bold font-primary text-[38px] leading-[0.92]'>
      {children}
    </h2>
  </Beat>
);

/** A headline number slamming in while it counts up; its label fades in on impact. */
export const SlamFigure = ({
  value,
  format,
  label,
  size = "md",
  delay = FIGURE_MS,
}: {
  value: number;
  format?: (value: number) => string;
  label: string;
  size?: "md" | "giant";
  delay?: number;
}) => (
  <div className='flex flex-col gap-1.5'>
    <Beat
      as='span'
      className={cn(
        "block origin-left font-bold font-primary tabular-nums leading-[0.85]",
        size === "giant" ? "text-[112px]" : "text-[34px]",
      )}
      delay={delay}
      role='slam'>
      <CountUp delay={delay} format={format} value={value} />
    </Beat>
    <Beat
      as='span'
      className='block text-[13px] text-[oklch(0.85_0.03_85/0.75)]'
      delay={delay + SLAM_IMPACT_MS}
      role='deco'>
      {label}
    </Beat>
  </div>
);
