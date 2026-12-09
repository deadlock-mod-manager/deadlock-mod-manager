import { useContext } from "react";
import { useTranslation } from "react-i18next";
import type { RitualStory } from "@/lib/ritual/story";
import { cn } from "@/lib/utils";
import {
  Beat,
  CountUp,
  RitualFormatContext,
  type RitualVars,
  stagger,
} from "../ritual-motion";
import { SLAM_IMPACT_MS } from "../text-columns";

const CX = 320;
const CY = 270;
const BRASS = "oklch(0.8 0.1 82)";
const SOUL = "oklch(0.9 0.1 205)";
const SPIRES = 16;

const TITLE_MS = 600;
const SLAM_MS = TITLE_MS + 350;
// The seal's soul is struck as the number lands.
const IMPACT_MS = SLAM_MS + SLAM_IMPACT_MS;
const SUPPORT_MS = SLAM_MS + 300;

const ink = (delay: number, duration: number): RitualVars => ({
  "--d": `${delay}ms`,
  "--ink": `${duration}ms`,
});

const point = (radius: number, turn: number, side = 0) => {
  const angle = turn * 2 * Math.PI - Math.PI / 2;
  return {
    x: CX + Math.cos(angle) * radius - Math.sin(angle) * side,
    y: CY + Math.sin(angle) * radius + Math.cos(angle) * side,
  };
};

const arc = (radius: number, sweep: 0 | 1) =>
  `M${CX - radius},${CY} A${radius},${radius} 0 0 ${sweep} ${CX + radius},${CY}`;

// Long spires on the cardinal turns, short ones between: a deco sunburst inked outward.
const SPIRE_PATHS = Array.from({ length: SPIRES }, (_, index) => {
  const turn = index / SPIRES;
  const long = index % 2 === 0;
  const base = point(60, turn);
  const tip = point(long ? 140 : 112, turn);
  const left = point(long ? 96 : 84, turn, long ? -7 : -4);
  const right = point(long ? 96 : 84, turn, long ? 7 : 4);
  return `M${base.x},${base.y} L${left.x},${left.y} L${tip.x},${tip.y} L${right.x},${right.y} Z`;
});

// Inked clockwise from the top, so neighbours start one after another around the dial.
const SPIRE_ORDER = SPIRE_PATHS.map((_, index) => 260 + index * 20);

const RINGS = [
  { radius: 190, width: 1.5, opacity: 1, delay: 0, duration: 800, rotate: -90 },
  {
    radius: 178,
    width: 0.75,
    opacity: 0.6,
    delay: 90,
    duration: 760,
    rotate: 90,
  },
  {
    radius: 145,
    width: 1,
    opacity: 0.85,
    delay: 180,
    duration: 700,
    rotate: -90,
  },
];

const INSCRIPTION_STYLE: RitualVars = { "--d": "700ms" };
const SOUL_STYLE: RitualVars = { "--d": `${IMPACT_MS}ms` };
const PING_STYLE: RitualVars = {
  left: CX,
  top: CY,
  "--d": `${IMPACT_MS}ms`,
};

/**
 * The opening seal, inked stroke by stroke: rings, a sunburst, the Hidden
 * King's amber and the Archmother's sapphire around a soul, the period on its rim.
 */
export const IntroSeal = ({ story }: { story: RitualStory }) => {
  const { t } = useTranslation();
  const tall = useContext(RitualFormatContext) === "tall";
  return (
    <div
      aria-hidden
      className={cn(
        "absolute inset-0",
        // Centred and smaller in 9:16, so the outer ring stays above the cut.
        tall && "origin-top -translate-x-10 scale-[0.8]",
      )}>
      <svg
        className='absolute top-0 left-0'
        height={540}
        viewBox='0 0 538 540'
        width={538}>
        <defs>
          <path d={arc(156, 1)} id='ritual-intro-top' />
          <path d={arc(166, 0)} id='ritual-intro-bottom' />
        </defs>
        {RINGS.map((ring) => (
          <circle
            className='ritual-intro-ink'
            cx={CX}
            cy={CY}
            fill='none'
            key={ring.radius}
            pathLength={1}
            r={ring.radius}
            stroke={BRASS}
            strokeDasharray={1}
            strokeOpacity={ring.opacity}
            strokeWidth={ring.width}
            style={ink(ring.delay, ring.duration)}
            transform={`rotate(${ring.rotate} ${CX} ${CY})`}
          />
        ))}
        {SPIRE_PATHS.map((path, index) => (
          <path
            className='ritual-intro-ink'
            d={path}
            fill='oklch(0.8 0.1 82 / 0.08)'
            key={path}
            pathLength={1}
            stroke={BRASS}
            strokeDasharray={1}
            strokeLinejoin='round'
            strokeOpacity={index % 2 === 0 ? 0.95 : 0.6}
            strokeWidth={1}
            style={ink(SPIRE_ORDER[index] ?? 0, 450)}
          />
        ))}
        <path
          className='ritual-intro-ink'
          d={`M${CX},${CY - 48} A48,48 0 0 0 ${CX},${CY + 48}`}
          fill='none'
          pathLength={1}
          stroke='oklch(0.78 0.14 70)'
          strokeDasharray={1}
          strokeLinecap='round'
          strokeWidth={3}
          style={ink(560, 600)}
        />
        <path
          className='ritual-intro-ink'
          d={`M${CX},${CY - 48} A48,48 0 0 1 ${CX},${CY + 48}`}
          fill='none'
          pathLength={1}
          stroke='oklch(0.62 0.14 250)'
          strokeDasharray={1}
          strokeLinecap='round'
          strokeWidth={3}
          style={ink(560, 600)}
        />
        <g
          className='ritual-deco fill-[oklch(0.85_0.08_82)] font-mono'
          fontSize={11}
          letterSpacing={3}
          style={INSCRIPTION_STYLE}>
          <text>
            <textPath
              href='#ritual-intro-top'
              startOffset='50%'
              textAnchor='middle'>
              {`◆  ${story.period.toUpperCase()}  ◆`}
            </textPath>
          </text>
          <text>
            <textPath
              href='#ritual-intro-bottom'
              startOffset='50%'
              textAnchor='middle'>
              {t("ritual.title").toUpperCase()}
            </textPath>
          </text>
        </g>
        <path
          className='ritual-pop origin-center drop-shadow-[0_0_12px_oklch(0.85_0.12_205/0.8)] [transform-box:fill-box]'
          d={`M${CX},${CY - 30} C${CX + 14},${CY - 10} ${CX + 16},${CY + 10} ${CX},${CY + 22} C${CX - 16},${CY + 10} ${CX - 14},${CY - 10} ${CX},${CY - 30} Z`}
          fill={SOUL}
          style={SOUL_STYLE}
        />
      </svg>
      <span
        className='ritual-ping absolute size-16 rounded-full border-2 border-[oklch(0.9_0.1_205)]'
        style={PING_STYLE}
      />
    </div>
  );
};

/** The opening: the title, then the matches the period held. */
export const PageIntro = ({ story }: { story: RitualStory }) => {
  const { t } = useTranslation();
  const { ritual } = story;
  return (
    <div className='flex flex-1 flex-col justify-between'>
      <Beat delay={TITLE_MS} role='lead'>
        <h1 className='font-bold font-primary text-[58px] leading-[0.86]'>
          {t("ritual.intro.title")}
        </h1>
      </Beat>
      <div className='flex flex-col gap-1.5'>
        <Beat
          as='span'
          className='font-bold font-primary text-[112px] tabular-nums leading-[0.85]'
          delay={SLAM_MS}
          role='slam'>
          <CountUp delay={SLAM_MS} value={ritual.matches} />
        </Beat>
        <Beat
          as='p'
          className='text-[13px] text-[oklch(0.85_0.03_85/0.75)]'
          delay={stagger(0, SUPPORT_MS)}
          role='support'>
          {t("ritual.intro.matches", { count: ritual.matches })},{" "}
          {t("ritual.intro.hours", {
            count: Math.max(1, Math.round(ritual.seconds / 3600)),
          })}
        </Beat>
      </div>
      <Beat
        as='p'
        className='text-primary text-xs uppercase tracking-[0.3em]'
        delay={stagger(1, SUPPORT_MS, 70)}
        role='support'>
        {t("ritual.intro.push")}
      </Beat>
    </div>
  );
};
