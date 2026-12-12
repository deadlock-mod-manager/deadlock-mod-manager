import { type ReactNode, type Ref, useContext } from "react";
import type { DeadlockHero } from "@/lib/deadlock-api";
import { heroBackdrop } from "@/lib/ritual/story";
import { PAGE_SIZE } from "@/lib/ritual/story-export";
import { cn } from "@/lib/utils";
import { RitualFormatContext, type RitualVars, Souls } from "./ritual-motion";

/**
 * Each stretch of the lane has its own ground: warm ink, the Hidden King's
 * amber, the Archmother's sapphire, and oxblood for the fights.
 */
export const RITUAL_TONES = {
  opening: "oklch(0.16 0.014 60)",
  guardian: "oklch(0.22 0.05 250)",
  walker: "oklch(0.2 0.07 25)",
  baseGuardian: "oklch(0.24 0.07 60)",
  shrines: "oklch(0.19 0.045 245)",
  patron: "oklch(0.17 0.025 75)",
} as const satisfies Record<string, string>;

export type RitualTone = keyof typeof RITUAL_TONES;

// Paper grain, drawn by the browser so exports keep it.
const GRAIN = `url("data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='g'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0.95 0 0 0 0 0.88 0 0 0 0 0.75 0 0 0 0.55 0'/></filter><rect width='100%' height='100%' filter='url(#g)'/></svg>",
)}")`;

interface RitualPageProps {
  index: number;
  count: number;
  tone: RitualTone;
  /** The lane objective this page stands for; the opening page has none. */
  objective: string | null;
  /** The hero whose hero-select art fills the right of the page; the text keeps the left. */
  hero?: DeadlockHero;
  /** Drawn over that art, such as the hero in 3D. */
  art?: ReactNode;
  /** The art fills the whole page instead of a cut on the right. */
  fullBleed?: boolean;
  children: ReactNode;
  ref?: Ref<HTMLDivElement>;
}

/** The lane across the top: drawn up to the page shown, its markers lit. */
const LaneProgress = ({ index, count }: { index: number; count: number }) => {
  const reached = index / Math.max(1, count - 1);
  // Starts at the previous page's length, so each cut extends the line one step.
  const line: RitualVars = {
    width: `${reached * 100}%`,
    "--from": String(index > 0 ? (index - 1) / index : 0),
  };
  return (
    <div
      aria-hidden
      className='relative flex h-3 flex-1 items-center justify-between'>
      <span className='absolute inset-x-0 top-1/2 h-px bg-[oklch(0.92_0.03_85/0.2)]' />
      <span
        className='ritual-draw absolute top-1/2 left-0 h-px bg-primary'
        style={line}
      />
      {Array.from({ length: count }, (_, marker) => {
        const style: RitualVars = { "--d": "300ms" };
        return (
          <span
            className={cn(
              "relative size-1.5 rotate-45 bg-[oklch(0.92_0.03_85/0.3)]",
              marker < index && "bg-primary",
              marker === index && "ritual-ignite bg-primary",
              marker === index &&
                "size-2.5 shadow-[0_0_10px_2px_hsl(var(--primary)/0.75)]",
            )}
            data-ritual-turn={marker === index ? "lane" : undefined}
            key={marker}
            style={style}
          />
        );
      })}
    </div>
  );
};

const CORNERS = [
  "top-3 left-3",
  "top-3 right-3 rotate-90",
  "bottom-3 right-3 rotate-180",
  "bottom-3 left-3 -rotate-90",
];

/** Deco brackets on the four corners of the frame. */
const Corners = () => (
  <>
    {CORNERS.map((place) => (
      <svg
        aria-hidden
        className={cn("absolute z-20 size-7 text-primary/70", place)}
        key={place}
        viewBox='0 0 28 28'>
        <path d='M1 27V1h26' fill='none' stroke='currentColor' />
        <path
          d='M5 23V5h18'
          fill='none'
          stroke='currentColor'
          strokeOpacity='0.45'
        />
        <rect
          fill='currentColor'
          height='4'
          transform='rotate(45 5 5)'
          width='4'
          x='3'
          y='3'
        />
      </svg>
    ))}
  </>
);

/**
 * A story page at half its export size. Wide: the text on the left, the hero
 * cut in on the right. Tall: the hero cut in on top, the text below.
 */
export const RitualPage = ({
  index,
  count,
  tone,
  objective,
  hero,
  art,
  fullBleed,
  children,
  ref,
}: RitualPageProps) => {
  const tall = useContext(RitualFormatContext) === "tall";
  const backdrop = heroBackdrop(hero);
  const split = Boolean(backdrop || art);
  return (
    <div
      className='relative isolate flex shrink-0 flex-col overflow-hidden text-[oklch(0.95_0.02_85)]'
      ref={ref}
      style={{
        ...PAGE_SIZE[tall ? "tall" : "wide"],
        backgroundColor: RITUAL_TONES[tone],
      }}>
      {split && (
        <div
          className={cn(
            "absolute z-0 overflow-hidden",
            fullBleed && "inset-0",
            !fullBleed &&
              (tall
                ? "inset-x-0 top-0 h-[54%] [clip-path:polygon(0_0,100%_0,100%_100%,0_88%)]"
                : "inset-y-0 right-0 w-[56%] [clip-path:polygon(22%_0,100%_0,100%_100%,0_100%)]"),
          )}
          data-ritual-turn='art'>
          {!fullBleed && (
            <div
              aria-hidden
              className='ritual-wipe absolute inset-0 bg-[repeating-linear-gradient(115deg,oklch(0.85_0.09_85/0.14)_0_1px,transparent_1px_7px)]'
              style={{ backgroundColor: "oklch(0.88 0.05 80 / 0.07)" }}
            />
          )}
          {backdrop && (
            <div
              className='ritual-drift absolute inset-0 bg-cover bg-right opacity-90 mix-blend-lighten'
              style={{ backgroundImage: `url(${backdrop})` }}
            />
          )}
          {fullBleed && (
            <div
              aria-hidden
              className={cn(
                "absolute inset-0",
                tall
                  ? "bg-[linear-gradient(0deg,oklch(0.14_0.05_25)_10%,oklch(0.14_0.05_25/0.75)_34%,transparent_60%)]"
                  : "bg-[linear-gradient(90deg,oklch(0.14_0.05_25)_8%,oklch(0.14_0.05_25/0.75)_32%,transparent_58%)]",
              )}
            />
          )}
          {tall && !fullBleed ? (
            <div className='absolute inset-x-0 top-10 bottom-[6%]'>{art}</div>
          ) : (
            art
          )}
        </div>
      )}
      <div
        aria-hidden
        className='pointer-events-none absolute inset-0 z-10 bg-[radial-gradient(90%_80%_at_15%_115%,oklch(0.85_0.13_80/0.2),transparent_60%)]'
      />
      <div
        aria-hidden
        className='pointer-events-none absolute inset-0 z-10 opacity-[0.12] mix-blend-overlay'
        style={{ backgroundImage: GRAIN }}
      />
      <Souls />
      <Corners />
      <div
        className={cn(
          "relative z-20 flex items-center gap-6 pt-7",
          tall ? "px-9" : "px-12",
        )}>
        <p
          className={cn(
            "ritual-rise shrink-0 font-semibold text-[10px] text-primary uppercase tracking-[0.4em]",
            tall ? "w-28" : "w-40",
          )}>
          {objective}
        </p>
        <LaneProgress count={count} index={index} />
      </div>
      <div
        className={cn(
          "relative z-20 flex min-h-0 flex-1 flex-col",
          tall ? "px-9 pt-5 pb-20" : "px-12 pt-5 pb-12",
          split && !tall && "w-[48%]",
          // Below the cut, and clear of the captions vertical apps lay over the bottom.
          split && tall && !fullBleed && "mt-[470px]",
          tall && fullBleed && "justify-end",
        )}>
        {children}
      </div>
    </div>
  );
};
