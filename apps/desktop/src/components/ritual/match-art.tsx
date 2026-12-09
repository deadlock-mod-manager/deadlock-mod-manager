import { useContext } from "react";
import { useTranslation } from "react-i18next";
import { useMatchDetails } from "@/hooks/use-player-stats";
import {
  MINIMAP_URL,
  matchMarks,
  soulStretches,
} from "@/lib/ritual/match-story";
import type { RitualStory } from "@/lib/ritual/story";
import type { MatchHistoryEntry } from "@/lib/stats/api";
import { cn } from "@/lib/utils";
import { RitualFormatContext, type RitualVars } from "./ritual-motion";

const useMatchPlayer = (story: RitualStory, match: MatchHistoryEntry) => {
  const details = useMatchDetails(match.match_id, story.accountId);
  if (!details.match || !details.player) return null;
  return { players: details.match.players, me: details.player };
};

const RECORD = 520;
const TURNS = 7;
const OUTER = 236;
const INNER = 104;
const GROOVE_START_MS = 900;
const ARM_STYLE: RitualVars = { "--d": "250ms" };

/** Where the needle is at a moment of the match: the groove runs from the rim inwards. */
const groovePoint = (share: number) => {
  const angle = share * TURNS * 2 * Math.PI - Math.PI / 2;
  const radius = OUTER - (OUTER - INNER) * share;
  return {
    x: RECORD / 2 + Math.cos(angle) * radius,
    y: RECORD / 2 + Math.sin(angle) * radius,
  };
};

const groovePath = (from: number, to: number) => {
  const steps = Math.max(2, Math.round((to - from) * TURNS * 90));
  return Array.from({ length: steps + 1 }, (_, step) => {
    const { x, y } = groovePoint(from + ((to - from) * step) / steps);
    return `${step === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
};

/**
 * The match pressed as a 78: one turn of the groove is a stretch of the
 * match, cut wider and brighter where the souls came faster, a spark at each kill.
 */
export const RecordArt = ({
  story,
  match,
}: {
  story: RitualStory;
  match: MatchHistoryEntry;
}) => {
  const { t } = useTranslation();
  const data = useMatchPlayer(story, match);
  const duration = Math.max(1, match.match_duration_s);
  const stretches = data ? soulStretches(data.me) : [];
  const richest = Math.max(1, ...stretches.map((stretch) => stretch.souls));
  const kills = data ? matchMarks(data.players, data.me).kills : [];
  const hero = story.heroesById.get(match.hero_id);
  const drawnMs = GROOVE_START_MS + stretches.length * 140;
  // The phone shape leaves no room beside the record for its caption.
  const tall = useContext(RitualFormatContext) === "tall";
  return (
    <div aria-hidden className='absolute inset-0'>
      <div
        className='absolute top-[22px] left-[78px] origin-top-left scale-[0.82]'
        style={{ width: RECORD, height: RECORD }}>
        <div className='ritual-spin absolute inset-0'>
          <svg
            className='absolute inset-0'
            height={RECORD}
            viewBox={`0 0 ${RECORD} ${RECORD}`}
            width={RECORD}>
            <circle
              cx={RECORD / 2}
              cy={RECORD / 2}
              fill='oklch(0.13 0.01 60)'
              r={RECORD / 2 - 4}
              stroke='oklch(0.3 0.02 70)'
            />
            {Array.from({ length: 26 }, (_, ring) => (
              <circle
                cx={RECORD / 2}
                cy={RECORD / 2}
                fill='none'
                key={ring}
                r={INNER + ring * 5.4}
                stroke='oklch(0.22 0.01 60)'
                strokeWidth={0.8}
              />
            ))}
            {stretches.map((stretch, at) => {
              const share = stretch.souls / richest;
              const style: RitualVars = {
                "--d": `${GROOVE_START_MS + at * 140}ms`,
              };
              return (
                <path
                  className='ritual-groove'
                  d={groovePath(
                    stretch.fromS / duration,
                    stretch.toS / duration,
                  )}
                  fill='none'
                  key={stretch.toS}
                  pathLength={1}
                  stroke={`oklch(${0.55 + share * 0.4} ${0.05 + share * 0.08} 205)`}
                  strokeDasharray={1}
                  strokeLinecap='round'
                  strokeWidth={1 + share * 4.5}
                  style={style}
                />
              );
            })}
            <circle
              cx={RECORD / 2}
              cy={RECORD / 2}
              fill='oklch(0.34 0.1 25)'
              r={86}
              stroke='hsl(var(--primary))'
            />
            <circle
              cx={RECORD / 2}
              cy={RECORD / 2}
              fill='none'
              r={76}
              stroke='hsl(var(--primary))'
              strokeOpacity={0.5}
            />
            <text
              className='fill-[oklch(0.95_0.03_85)] font-primary'
              fontSize={26}
              textAnchor='middle'
              x={RECORD / 2}
              y={RECORD / 2 - 14}>
              {hero?.name}
            </text>
            <text
              className='fill-primary font-mono'
              fontSize={11}
              letterSpacing={3}
              textAnchor='middle'
              x={RECORD / 2}
              y={RECORD / 2 + 32}>
              {t("ritual.record.label")}
            </text>
            <circle
              cx={RECORD / 2}
              cy={RECORD / 2}
              fill='oklch(0.1 0 0)'
              r={6}
            />
          </svg>
          {kills.map((kill, at) => {
            const point = groovePoint(Math.min(1, kill.timeS / duration));
            const style: RitualVars = {
              left: point.x,
              top: point.y,
              "--d": `${GROOVE_START_MS + (kill.timeS / duration) * (drawnMs - GROOVE_START_MS)}ms`,
            };
            return (
              <span
                className='ritual-mark absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary shadow-[0_0_10px_3px_hsl(var(--primary)/0.7)]'
                // oxlint-disable-next-line react/no-array-index-key -- two kills can land in the same second; the list never reorders
                key={`${kill.timeS}:${at}`}
                style={style}
              />
            );
          })}
        </div>
        {/* Outside the spin: a highlight stays put while the vinyl turns under it. */}
        <svg
          className='absolute inset-0'
          height={RECORD}
          viewBox={`0 0 ${RECORD} ${RECORD}`}
          width={RECORD}>
          <path
            d={`M${RECORD / 2 - 200},${RECORD / 2 - 150} A250,250 0 0 1 ${RECORD / 2 + 150},${RECORD / 2 - 200}`}
            fill='none'
            stroke='oklch(0.95 0.02 85 / 0.08)'
            strokeWidth={36}
          />
        </svg>
        <div
          className='ritual-arm absolute top-[-6px] right-[-38px] h-[300px] w-[40px] origin-[50%_14px]'
          style={ARM_STYLE}>
          <span className='absolute top-0 left-1/2 size-7 -translate-x-1/2 rounded-full border border-primary bg-[oklch(0.2_0.02_70)]' />
          <span className='absolute top-[14px] left-1/2 h-[250px] w-[5px] -translate-x-1/2 origin-top rotate-[24deg] rounded-full bg-[linear-gradient(90deg,oklch(0.75_0.08_85),oklch(0.5_0.06_80))]' />
        </div>
      </div>
      {!tall && (
        <p className='absolute right-10 bottom-8 max-w-[300px] text-right font-mono text-[9px] text-[oklch(0.85_0.03_85/0.6)] uppercase tracking-[0.2em]'>
          {t("ritual.record.caption")}
        </p>
      )}
    </div>
  );
};

/** A shaft of light standing up off the map, where something happened. */
const Beam = ({
  left,
  top,
  delay,
  tall,
  tone,
}: {
  left: number;
  top: number;
  delay: string;
  tall: number;
  tone: "kill" | "death";
}) => {
  const style: RitualVars = {
    left: `${left * 100}%`,
    top: `${top * 100}%`,
    "--d": delay,
  };
  const colour =
    tone === "kill"
      ? "from-[oklch(0.92_0.12_85)] shadow-[0_0_18px_4px_oklch(0.85_0.13_80/0.55)]"
      : "from-[oklch(0.68_0.22_25)] shadow-[0_0_14px_3px_oklch(0.6_0.22_25/0.5)]";
  return (
    <span className='absolute [transform-style:preserve-3d]' style={style}>
      <span className='absolute bottom-0 left-[-1.5px] origin-bottom [transform:rotateX(90deg)]'>
        <span
          className={`ritual-beam block w-[3px] origin-bottom bg-gradient-to-t to-transparent ${colour}`}
          style={{ height: tall }}
        />
      </span>
      <span
        className={`ritual-ping absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 ${tone === "kill" ? "border-primary" : "border-[oklch(0.65_0.22_25)]"}`}
      />
      <span
        className={`ritual-mark absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full ${tone === "kill" ? "bg-[oklch(0.95_0.1_85)]" : "bg-[oklch(0.68_0.22_25)]"}`}
      />
    </span>
  );
};

/** The match's kills and deaths lit up on the city, in the order they happened. */
export const MapArt = ({
  story,
  match,
}: {
  story: RitualStory;
  match: MatchHistoryEntry;
}) => {
  const { t } = useTranslation();
  const data = useMatchPlayer(story, match);
  const marks = data ? matchMarks(data.players, data.me) : null;
  const duration = Math.max(1, match.match_duration_s);
  const at = (timeS: number) => `${900 + (timeS / duration) * 2200}ms`;
  const tall = useContext(RitualFormatContext) === "tall";
  return (
    <div
      aria-hidden
      className='absolute inset-0 [perspective:1000px] [perspective-origin:55%_10%]'>
      <div
        className={cn(
          "absolute size-[480px] [transform-style:preserve-3d]",
          // Narrower and higher in 9:16, so the pins stand clear of the cut and the key.
          tall
            ? "top-0 left-[30px] origin-top scale-[0.8]"
            : "top-[30px] left-[70px]",
        )}>
        <div className='ritual-tilt absolute inset-0 [transform:rotateX(55deg)_rotateZ(-30deg)] [transform-style:preserve-3d]'>
          {/* The minimap's streets are dark on clear: inverted, they read as gold ink on the page. */}
          <div
            className='absolute inset-0 bg-cover opacity-90 [filter:invert(1)_sepia(1)_saturate(2)_hue-rotate(-12deg)_brightness(0.22)_contrast(1.6)_drop-shadow(0_0_1px_oklch(0.85_0.12_80))_drop-shadow(0_0_22px_oklch(0.7_0.14_60/0.5))]'
            style={{ backgroundImage: `url(${MINIMAP_URL})` }}
          />
          {marks?.deaths.map((death) => (
            <Beam
              delay={at(death.timeS)}
              key={`d${death.timeS}`}
              left={death.left}
              tall={60}
              tone='death'
              top={death.top}
            />
          ))}
          {marks?.kills.map((kill, index) => (
            <Beam
              delay={at(kill.timeS)}
              // oxlint-disable-next-line react/no-array-index-key -- two kills can land in the same second; the list never reorders
              key={`k${kill.timeS}:${index}`}
              left={kill.left}
              tall={110}
              tone='kill'
              top={kill.top}
            />
          ))}
        </div>
      </div>
      <div className='pointer-events-none absolute inset-0 bg-[radial-gradient(60%_55%_at_60%_50%,transparent_40%,oklch(0.14_0.05_25/0.9))]' />
      <p className='absolute right-10 bottom-8 flex gap-4 font-mono text-[10px] text-[oklch(0.85_0.03_85/0.7)] uppercase tracking-[0.2em]'>
        <span>
          <span className='mr-1.5 inline-block size-2 rounded-full bg-[oklch(0.95_0.1_85)]' />
          {t("ritual.map.kills")}
        </span>
        <span>
          <span className='mr-1.5 inline-block size-2 rounded-full bg-[oklch(0.68_0.22_25)]' />
          {t("ritual.map.deaths")}
        </span>
      </p>
    </div>
  );
};
