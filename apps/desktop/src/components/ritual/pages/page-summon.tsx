import { useContext } from "react";
import { useTranslation } from "react-i18next";
import type { RitualStory } from "@/lib/ritual/story";
import { cn } from "@/lib/utils";
import { Beat, RitualFormatContext, type RitualVars } from "../ritual-motion";

const SIZE = 400;
const C = SIZE / 2;
const GOLD = "oklch(0.8 0.1 82)";
const SOUL = "oklch(0.9 0.1 205)";
const INK = "oklch(0.13 0.02 60)";

const WHISPER_MS = 100;
const TRACE_MS = 450;
const TRACE_LEN = 1400;
const EYE_MS = 2250;
const TITLE_MS = 2450;
const PERIOD_MS = 2950;
const LINE_MS = 3200;
const INSCRIPTION_R = 169;

const delayed = (delay: number): RitualVars => ({ "--d": `${delay}ms` });
const ink = (delay: number, duration: number): RitualVars => ({
  "--d": `${delay}ms`,
  "--ink": `${duration}ms`,
});

const polar = (radius: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  return { x: C + Math.cos(a) * radius, y: C + Math.sin(a) * radius };
};
const xy = ({ x, y }: { x: number; y: number }) =>
  `${x.toFixed(1)},${y.toFixed(1)}`;

// A {7/3} star walked in one stroke: every third vertex, back to the first.
const TRACE = Array.from({ length: 8 }, (_, step) =>
  polar(150, -90 + (((step * 3) % 7) * 360) / 7),
);
const SIGIL = TRACE.map((p, step) => `${step ? "L" : "M"}${xy(p)}`).join(" ");
// Equal edges at constant speed: the pen reaches vertex k at k/7 of the trace.
const VERTICES = TRACE.slice(1).map((p, i) => ({
  p,
  delay: Math.round(TRACE_MS + (TRACE_LEN * (i + 1)) / 7),
}));

// Golden-angle spacing; the last soul lands as the eye opens.
const ORBS = Array.from({ length: 18 }, (_, i) => {
  const a = i * 137.5;
  return {
    delay: 400 + i * 55,
    path: `M${xy(polar(290, a))} C${xy(polar(230, a + 70))} ${xy(polar(110, a + 140))} ${C},${C}`,
  };
});

const RINGS = [
  { r: 186, width: 1.5, opacity: 1, delay: 0, rotate: -90 },
  { r: 160, width: 0.75, opacity: 0.6, delay: 120, rotate: 90 },
];

// Negative delays: the smoke is already hanging when the page opens.
const SMOKE = [
  { at: "30% 40%", o: 0.5, d: -1800 },
  { at: "70% 62%", o: 0.4, d: -900 },
];

const RING_PATH = `M${C},${C - INSCRIPTION_R} A${INSCRIPTION_R},${INSCRIPTION_R} 0 1 1 ${C},${C + INSCRIPTION_R} A${INSCRIPTION_R},${INSCRIPTION_R} 0 1 1 ${C},${C - INSCRIPTION_R}`;
const NIB_STYLE: RitualVars = {
  offsetPath: `path("${SIGIL}")`,
  ...ink(TRACE_MS, TRACE_LEN),
};
const PING_STYLE: RitualVars = { left: C, top: C, ...delayed(EYE_MS + 80) };
const EYE = `M${C - 46},${C} Q${C},${C - 34} ${C + 46},${C} Q${C},${C + 34} ${C - 46},${C} Z`;

/** The cold open: a sigil drawn in one stroke, fed souls until the Patron's eye opens. */
export const PageSummon = ({ story }: { story: RitualStory }) => {
  const { t } = useTranslation();
  const tall = useContext(RitualFormatContext) === "tall";
  const scale = tall ? 1.05 : 0.66;
  const inscription = t("ritual.summon.inscription").toUpperCase();
  return (
    <div
      className={cn(
        "relative flex flex-1 flex-col items-center justify-center text-center",
        tall ? "gap-5" : "gap-2",
      )}>
      <div
        aria-hidden
        className='pointer-events-none absolute -inset-x-12 -inset-y-10'>
        {SMOKE.map((puff) => {
          const style: RitualVars = {
            "--o": String(puff.o),
            "--d": `${puff.d}ms`,
            background: `radial-gradient(40% 35% at ${puff.at}, oklch(0.62 0.03 70 / 0.4), transparent 70%)`,
          };
          return (
            <div
              className='ritual-smoke absolute inset-0'
              key={puff.at}
              style={style}
            />
          );
        })}
      </div>
      <Beat
        as='p'
        className='relative text-[11px] text-[oklch(0.85_0.03_85/0.7)] uppercase tracking-[0.4em]'
        delay={WHISPER_MS}
        role='deco'>
        {t("ritual.summon.whisper")}
      </Beat>
      <div
        aria-hidden
        className='relative shrink-0'
        data-ritual-turn='anchor'
        style={{ width: SIZE * scale, height: SIZE * scale }}>
        <div
          className='absolute top-0 left-0 origin-top-left'
          style={{ width: SIZE, height: SIZE, transform: `scale(${scale})` }}>
          <svg
            className='absolute inset-0 overflow-visible'
            height={SIZE}
            viewBox={`0 0 ${SIZE} ${SIZE}`}
            width={SIZE}>
            <defs>
              <path d={RING_PATH} id='ritual-summon-ring' />
            </defs>
            {RINGS.map((ring) => (
              <circle
                className='ritual-intro-ink'
                cx={C}
                cy={C}
                fill='none'
                key={ring.r}
                pathLength={1}
                r={ring.r}
                stroke={GOLD}
                strokeDasharray={1}
                strokeOpacity={ring.opacity}
                strokeWidth={ring.width}
                style={ink(ring.delay, 900)}
                transform={`rotate(${ring.rotate} ${C} ${C})`}
              />
            ))}
            <g className='ritual-summon-orbit'>
              <text
                className='ritual-deco fill-[oklch(0.85_0.08_82)] font-mono'
                fontSize={9}
                style={delayed(EYE_MS)}>
                <textPath
                  href='#ritual-summon-ring'
                  lengthAdjust='spacing'
                  textLength={Math.floor(2 * Math.PI * INSCRIPTION_R)}>
                  {`${inscription} ${inscription} `}
                </textPath>
              </text>
            </g>
            <path
              className='ritual-summon-trace'
              d={SIGIL}
              fill='none'
              pathLength={1}
              stroke={GOLD}
              strokeDasharray={1}
              strokeLinejoin='round'
              strokeWidth={1.5}
              style={ink(TRACE_MS, TRACE_LEN)}
            />
            {VERTICES.map(({ p, delay }) => (
              <path
                className='ritual-pop origin-center drop-shadow-[0_0_6px_oklch(0.85_0.14_80/0.8)] [transform-box:fill-box]'
                d={`M${p.x},${p.y - 5} L${p.x + 5},${p.y} L${p.x},${p.y + 5} L${p.x - 5},${p.y} Z`}
                fill={GOLD}
                key={delay}
                style={delayed(delay)}
              />
            ))}
            <g className='ritual-deco' style={delayed(500)}>
              <g
                className='ritual-summon-open origin-center [transform-box:fill-box]'
                style={delayed(EYE_MS)}>
                <path
                  d={EYE}
                  fill={INK}
                  stroke={GOLD}
                  strokeWidth={1.5}
                  vectorEffect='non-scaling-stroke'
                />
                <circle cx={C} cy={C} fill='none' r={17} stroke={GOLD} />
                <circle
                  className='drop-shadow-[0_0_10px_oklch(0.85_0.12_205/0.9)]'
                  cx={C}
                  cy={C}
                  fill={SOUL}
                  r={8}
                />
              </g>
            </g>
          </svg>
          {ORBS.map((orb) => {
            const style: RitualVars = {
              offsetPath: `path("${orb.path}")`,
              "--d": `${orb.delay}ms`,
              "--flight": "900ms",
            };
            return (
              <span
                className='ritual-orb absolute top-0 left-0 size-2 rounded-full bg-[oklch(0.95_0.08_205)] shadow-[0_0_10px_3px_oklch(0.85_0.12_205/0.7)]'
                key={orb.path}
                style={style}
              />
            );
          })}
          <span
            className='ritual-summon-nib absolute top-0 left-0 size-2.5 rounded-full bg-[oklch(0.97_0.05_90)] shadow-[0_0_14px_4px_oklch(0.85_0.15_80/0.85)]'
            style={NIB_STYLE}
          />
          <span
            className='ritual-ping absolute size-16 rounded-full border-2 border-[oklch(0.9_0.1_205)]'
            style={PING_STYLE}
          />
        </div>
      </div>
      <h1
        className={cn(
          "ritual-summon-kindle relative whitespace-nowrap font-bold font-primary text-primary uppercase leading-none",
          tall ? "text-[72px]" : "text-[52px]",
        )}
        style={delayed(TITLE_MS)}>
        {t("ritual.summon.title")}
      </h1>
      <Beat
        as='p'
        className='relative font-mono text-[11px] text-primary/80 tracking-[0.35em]'
        delay={PERIOD_MS}
        role='support'>
        {`◆  ${story.period.toUpperCase()}  ◆`}
      </Beat>
      <Beat
        as='p'
        className='relative text-[13px] text-[oklch(0.85_0.03_85/0.75)]'
        delay={LINE_MS}
        role='support'>
        {t("ritual.summon.line")}
      </Beat>
    </div>
  );
};
