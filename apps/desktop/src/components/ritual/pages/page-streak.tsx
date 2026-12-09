import { useTranslation } from "react-i18next";
import type { RitualStory } from "@/lib/ritual/story";
import { RitualHeading } from "../ritual-figure";
import { Beat, type RitualVars, stagger } from "../ritual-motion";

const MAX_SHRINES = 20;
const LANE_FROM_MS = 350;
const LANE_SPAN_MS = 1400;
const LANE_DECAY = 0.94;
const LANE_MAX_GAP_MS = 320;
const ORIGIN = { x: 90, y: 450 };

/**
 * Where each shrine stands and when the lane reaches it: one segment per win,
 * gaps shrinking so the run gathers pace up to the last shrine.
 */
const shrineSchedule = (streak: number) => {
  const count = Math.min(streak, MAX_SHRINES);
  const gap = Math.min(
    LANE_MAX_GAP_MS,
    (LANE_SPAN_MS * (1 - LANE_DECAY)) / (1 - LANE_DECAY ** count),
  );
  const at = (index: number) => stagger(index, LANE_FROM_MS, gap, LANE_DECAY);
  const shrines = Array.from({ length: count }, (_, index) => {
    const t = (index + 1) / count;
    return {
      x: ORIGIN.x + t * 380,
      y: ORIGIN.y - t * 340 + Math.sin(t * 2 * Math.PI) * 28,
      from: at(index),
      lit: at(index + 1),
    };
  });
  return {
    shrines,
    litMs: at(count),
    size: Math.max(10, Math.min(26, 260 / count)),
  };
};

type Shrine = ReturnType<typeof shrineSchedule>["shrines"][number];

const segmentStyle = (
  from: { x: number; y: number },
  to: Shrine,
): RitualVars => ({
  left: from.x,
  top: from.y,
  width: Math.hypot(to.x - from.x, to.y - from.y),
  transform: `rotate(${Math.atan2(to.y - from.y, to.x - from.x)}rad)`,
  transformOrigin: "left center",
});

/** Shrines: the lane draws itself through one shrine per win, lighting each as it arrives. */
export const StreakArt = ({ story }: { story: RitualStory }) => {
  const streak = story.moments.longestWinStreak;
  const { shrines, size } = shrineSchedule(streak);
  const last = shrines.at(-1);
  if (!last) return null;
  const points = [ORIGIN, ...shrines];
  const box = { width: size, height: size };
  const flare = {
    left: -size * 1.5,
    top: -size * 1.5,
    width: size * 4,
    height: size * 4,
  };
  return (
    <div aria-hidden className='absolute inset-0'>
      <Beat className='absolute inset-0' delay={150} role='deco'>
        <svg
          className='absolute inset-0'
          height={540}
          viewBox='0 0 538 540'
          width={538}>
          <polyline
            fill='none'
            points={points.map((point) => `${point.x},${point.y}`).join(" ")}
            stroke='oklch(0.92 0.03 85 / 0.18)'
            strokeDasharray='2 5'
          />
        </svg>
        {shrines.map((shrine) => (
          <span
            className='absolute -translate-x-1/2 -translate-y-1/2 rotate-45 border border-[oklch(0.92_0.03_85/0.3)]'
            key={shrine.x}
            style={{ left: shrine.x, top: shrine.y, ...box }}
          />
        ))}
      </Beat>
      {shrines.map((shrine, index) => {
        const from = points[index] ?? ORIGIN;
        const lane: RitualVars = {
          "--d": `${shrine.from}ms`,
          "--dur": `${shrine.lit - shrine.from}ms`,
          animationTimingFunction: "linear",
        };
        const flareStyle: RitualVars = { ...flare, "--d": `${shrine.lit}ms` };
        return (
          <span key={shrine.x}>
            <span className='absolute h-0.5' style={segmentStyle(from, shrine)}>
              <span
                className='ritual-streak-lane block size-full bg-primary shadow-[0_0_8px_hsl(var(--primary)/0.6)]'
                style={lane}
              />
            </span>
            <span
              className='absolute -translate-x-1/2 -translate-y-1/2'
              style={{ left: shrine.x, top: shrine.y }}>
              <span
                className='ritual-streak-flare absolute rounded-full bg-[radial-gradient(closest-side,oklch(0.9_0.1_205/0.85),transparent)]'
                style={flareStyle}
              />
              <Beat as='span' className='block' delay={shrine.lit} role='pop'>
                <span
                  className='block rotate-45 border border-[oklch(0.95_0.08_85)] bg-primary shadow-[0_0_14px_3px_oklch(0.9_0.1_205/0.55)]'
                  style={box}
                />
              </Beat>
            </span>
          </span>
        );
      })}
      {streak > MAX_SHRINES && (
        <span
          className='absolute font-mono text-[13px] text-primary'
          style={{ left: last.x + size, top: last.y - size * 2 }}>
          <Beat as='span' delay={last.lit} role='deco'>
            +{streak - MAX_SHRINES}
          </Beat>
        </span>
      )}
    </div>
  );
};

/** Shrines: the longest run of wins, the count landing with the last shrine lit. */
export const PageStreak = ({ story }: { story: RitualStory }) => {
  const { t } = useTranslation();
  const streak = story.moments.longestWinStreak;
  const { litMs } = shrineSchedule(streak);
  return (
    <div className='flex flex-1 flex-col gap-8'>
      <RitualHeading>{t("ritual.streak.title")}</RitualHeading>
      <div className='flex flex-col gap-1.5'>
        <Beat
          as='span'
          className='block font-bold font-primary text-[112px] tabular-nums leading-[0.85]'
          delay={litMs}
          role='slam'>
          {streak}
        </Beat>
        <Beat
          as='span'
          className='block text-[13px] text-[oklch(0.85_0.03_85/0.75)]'
          delay={litMs + 80}
          role='support'>
          {t("ritual.streak.label")}
        </Beat>
      </div>
      <Beat className='mt-auto' delay={litMs + 200} role='support'>
        <p className='text-[15px] leading-snug'>{t("ritual.streak.line")}</p>
      </Beat>
    </div>
  );
};
