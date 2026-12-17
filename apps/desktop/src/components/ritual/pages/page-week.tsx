import { useTranslation } from "react-i18next";
import type { RitualStory } from "@/lib/ritual/story";
import { RitualHeading } from "../ritual-figure";
import { Beat, type RitualVars, stagger } from "../ritual-motion";
import { POP_PEAK_MS } from "../text-columns";

const DAYS = [0, 1, 2, 3, 4, 5, 6];
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const AXIS_HOURS = [0, 6, 12, 18];

const COLUMN = 14;
const PIER = 6;
const ROW = 36;
const PANE_W = 9;
const PANE_H = 24;
const GRID_LEFT = 156;
const GRID_TOP = 150;

const PEAK_AT = 300;
const PEAK_IMPACT = PEAK_AT + POP_PEAK_MS;
const WAVE_GAP = 70;
const WAVE_DECAY = 0.9;
const LIGHT_MS = 560;
const WAVE_END = Math.round(
  PEAK_IMPACT + WAVE_GAP / (1 - WAVE_DECAY) + LIGHT_MS,
);

// A known Monday, so weekday 0 is Monday in every locale.
const weekday = (day: number, language: string, format: "long" | "narrow") =>
  new Date(2024, 0, 1 + day).toLocaleDateString(language, { weekday: format });
const hourLabel = (hour: number, language: string) =>
  new Date(2024, 0, 1, hour).toLocaleTimeString(language, { hour: "numeric" });

const columnX = (hour: number) =>
  GRID_LEFT + hour * COLUMN + Math.floor(hour / 6) * PIER;
const rowY = (day: number) => GRID_TOP + day * ROW;

const findPeak = (week: number[][]) => {
  let peak = { day: 0, hour: 0, count: 0 };
  week.forEach((hours, day) =>
    hours.forEach((count, hour) => {
      if (count > peak.count) peak = { day, hour, count };
    }),
  );
  return peak;
};

const PIERS = [0, 6, 12, 18, 24].map((hour) => columnX(hour) - (PIER + 5) / 2);
const FACADE = [
  ...PIERS.map((x) => `M${x},0 V540`),
  "M0,96 H538 M0,104 H538 M0,132 H538",
  ...Array.from({ length: 28 }, (_, ray) => {
    const x = ray * 20;
    return `M${x},132 L${x + 10},108 L${x + 20},132`;
  }),
  "M0,412 H538 M0,418 H538",
].join(" ");

const FACADE_STYLE: RitualVars = { "--d": "0ms" };
const PEAK_STYLE: RitualVars = { "--d": `${PEAK_AT}ms` };
const FLARE_STYLE: RitualVars = { "--d": `${PEAK_IMPACT}ms` };

/** Base Guardian: the week as a facade of windows, each lit as bright as its hour was busy. */
export const WeekArt = ({ story }: { story: RitualStory }) => {
  const { i18n } = useTranslation();
  const { week } = story.moments;
  const peak = findPeak(week);
  const max = Math.max(1, peak.count);
  return (
    <div aria-hidden className='absolute inset-0'>
      <svg
        className='ritual-deco absolute inset-0'
        height={540}
        style={FACADE_STYLE}
        viewBox='0 0 538 540'
        width={538}>
        <path
          d={FACADE}
          fill='none'
          stroke='oklch(0.78 0.09 80 / 0.35)'
          strokeWidth={1}
        />
      </svg>
      {DAYS.map((day) =>
        HOURS.map((hour) => {
          const count = week[day]?.[hour] ?? 0;
          const isPeak =
            peak.count > 0 && day === peak.day && hour === peak.hour;
          const distance =
            Math.abs(day - peak.day) + Math.abs(hour - peak.hour);
          const light: RitualVars = {
            "--d": `${stagger(distance - 1, PEAK_IMPACT, WAVE_GAP, WAVE_DECAY)}ms`,
            opacity: 0.22 + (count / max) * 0.6,
          };
          return (
            <span
              className='absolute border border-[oklch(0.7_0.08_80/0.35)] bg-[oklch(0.15_0.02_60)]'
              key={`${day}-${hour}`}
              style={{
                left: columnX(hour),
                top: rowY(day),
                width: PANE_W,
                height: PANE_H,
              }}>
              {isPeak && (
                <span
                  className='ritual-pop absolute inset-0 bg-[oklch(0.9_0.13_80)] shadow-[0_0_14px_4px_oklch(0.82_0.15_72/0.75)]'
                  style={PEAK_STYLE}
                />
              )}
              {count > 0 && !isPeak && (
                <span
                  className='ritual-week-light absolute inset-0 bg-[oklch(0.84_0.14_72)]'
                  style={light}
                />
              )}
            </span>
          );
        }),
      )}
      {peak.count > 0 && (
        <span
          className='ritual-week-flare absolute size-8 rounded-full border-2 border-[oklch(0.9_0.13_80)] opacity-0'
          style={{
            ...FLARE_STYLE,
            left: columnX(peak.hour) + PANE_W / 2 - 16,
            top: rowY(peak.day) + PANE_H / 2 - 16,
          }}
        />
      )}
      <Beat
        className='absolute inset-0 text-[9px] text-[oklch(0.85_0.05_82/0.7)]'
        delay={WAVE_END - 300}
        role='deco'>
        {DAYS.map((day) => (
          <span
            className='absolute w-3 text-center'
            key={day}
            style={{ left: GRID_LEFT - 22, top: rowY(day) + 6 }}>
            {weekday(day, i18n.language, "narrow")}
          </span>
        ))}
        {AXIS_HOURS.map((hour) => (
          <span
            className='absolute tracking-[0.15em]'
            key={hour}
            style={{ left: columnX(hour) - 2, top: 396 }}>
            {hourLabel(hour, i18n.language)}
          </span>
        ))}
      </Beat>
    </div>
  );
};

/** Base Guardian: when the player plays, read off the facade's brightest window. */
export const PageWeek = ({ story }: { story: RitualStory }) => {
  const { t, i18n } = useTranslation();
  const peak = findPeak(story.moments.week);
  return (
    <div className='flex flex-1 flex-col gap-6'>
      <RitualHeading>{t("ritual.week.title")}</RitualHeading>
      <div className='mt-auto'>
        <Beat
          as='p'
          className='text-balance font-primary text-[30px] leading-[0.95]'
          delay={PEAK_IMPACT}
          role='support'>
          {t("ritual.week.peak", {
            day: weekday(peak.day, i18n.language, "long"),
            hour: hourLabel(peak.hour, i18n.language),
          })}
        </Beat>
        <Beat
          as='p'
          className='mt-2 text-[13px] text-[oklch(0.85_0.03_85/0.75)]'
          delay={stagger(1, PEAK_IMPACT)}
          role='support'>
          {t("ritual.week.count", { count: peak.count })}
        </Beat>
      </div>
    </div>
  );
};
