import { useTranslation } from "react-i18next";
import type { RitualStory } from "@/lib/ritual/story";
import { RitualHeading } from "../ritual-figure";
import { Beat, CountUp, type RitualVars } from "../ritual-motion";
import { SLAM_IMPACT_MS } from "../text-columns";

type Busiest = NonNullable<RitualStory["moments"]["busiestDay"]>;

const STAMP_AT = 350;
const STAMP_IMPACT = STAMP_AT + SLAM_IMPACT_MS;
const TALLY_AT = STAMP_IMPACT + 120;
const TALLY_MS = 1200;
const STROKE_MS = 200;
const MAX_MARKS = 40;
const GROUPS_PER_ROW = 4;
const LEAF_W = 262;

/** A stroke lands as CountUp's easeOutQuart crosses its share's midpoint, so chalk and count move together. */
const markDelay = (index: number, marks: number) =>
  Math.round(TALLY_AT + TALLY_MS * (1 - (1 - (index + 0.5) / marks) ** 0.25));

/** When the last chalk mark is down, for everything that waits on the tally. */
const tallyEnd = (matches: number) => {
  const marks = Math.min(matches, MAX_MARKS);
  return markDelay(marks - 1, marks) + STROKE_MS;
};

const parseDay = (day: string) => {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, date ?? 1);
};

const INK_STYLE: RitualVars = { "--d": `${STAMP_IMPACT}ms` };
const RINGS = [0, 1, 2, 3, 4, 5];

/** One chalk stroke: four uprights, then the fifth struck across them. */
const TallyMark = ({ index, marks }: { index: number; marks: number }) => {
  const group = Math.floor(index / 5);
  const stroke = index % 5;
  const row = Math.floor(group / GROUPS_PER_ROW);
  const inRow = Math.min(
    GROUPS_PER_ROW,
    Math.ceil(marks / 5) - row * GROUPS_PER_ROW,
  );
  const left = (LEAF_W - (inRow * 48 - 12)) / 2 + (group % GROUPS_PER_ROW) * 48;
  const top = 316 + row * 50;
  const jitter = ((index * 7) % 3) - 1;
  const style: RitualVars = {
    "--d": `${markDelay(index, marks)}ms`,
    opacity: 0.78 + ((index * 13) % 5) * 0.04,
  };
  if (stroke === 4) {
    return (
      <span
        className='absolute h-[3px] w-[42px] origin-left -rotate-[26deg]'
        style={{ left: left - 6, top: top + 26 + jitter }}>
        <span
          className='ritual-day-chalk absolute inset-0 origin-left rounded-full bg-[oklch(0.94_0.01_90)] [--sx:0] [--sy:1]'
          style={style}
        />
      </span>
    );
  }
  return (
    <span
      className='ritual-day-chalk absolute w-[3px] origin-top rounded-full bg-[oklch(0.94_0.01_90)] [--sx:1] [--sy:0]'
      style={{
        ...style,
        left: left + stroke * 9,
        top: top + jitter,
        height: 34 - jitter,
      }}
    />
  );
};

/** Base Guardian: the busiest day torn off a calendar, its date stamped and its matches chalked. */
export const DayArt = ({ busiest }: { busiest: Busiest }) => {
  const { t, i18n } = useTranslation();
  const date = parseDay(busiest.day);
  const marks = Math.min(busiest.matches, MAX_MARKS);
  return (
    <div
      aria-hidden
      className='absolute top-[58px] left-[205px] h-[420px] w-[262px] -rotate-2'>
      <Beat className='absolute inset-0' delay={100} role='support'>
        <div className='absolute inset-x-2 top-3 -bottom-3 bg-[oklch(0.17_0.02_65)] shadow-[0_8px_24px_oklch(0.08_0.02_60/0.7)]' />
        <div className='absolute inset-x-1 top-1.5 -bottom-1.5 bg-[oklch(0.2_0.02_65)]' />
        <div className='absolute inset-0 border border-[oklch(0.75_0.09_80/0.5)] bg-[oklch(0.23_0.025_65)]'>
          <div className='flex h-6 items-center justify-around bg-[oklch(0.15_0.02_60)] px-6'>
            {RINGS.map((ring) => (
              <span
                className='size-2.5 rounded-full border border-[oklch(0.75_0.09_80)] bg-[oklch(0.1_0.01_60)]'
                key={ring}
              />
            ))}
          </div>
          <div className='flex h-12 items-baseline justify-between border-[oklch(0.15_0.02_60)] border-t-2 border-dashed bg-[oklch(0.66_0.1_78)] px-4 pt-3 text-[oklch(0.18_0.03_60)]'>
            <span className='truncate font-bold font-primary text-[22px] uppercase leading-none tracking-[0.12em]'>
              {date.toLocaleDateString(i18n.language, { month: "long" })}
            </span>
            <span className='font-mono text-[11px] tracking-[0.2em]'>
              {date.getFullYear()}
            </span>
          </div>
          <p className='absolute inset-x-0 top-[246px] text-center font-semibold text-[11px] text-[oklch(0.82_0.08_82)] uppercase tracking-[0.4em]'>
            {date.toLocaleDateString(i18n.language, { weekday: "long" })}
          </p>
          <div className='absolute inset-x-6 top-[282px] h-px bg-[oklch(0.75_0.09_80/0.4)]' />
        </div>
      </Beat>
      <span
        className='ritual-day-ink absolute top-[96px] left-[56px] size-[150px] rounded-full border-2 border-[oklch(0.84_0.14_74)] opacity-0'
        style={INK_STYLE}
      />
      <Beat
        as='span'
        className='absolute inset-x-0 top-[86px] text-center font-bold font-primary text-[150px] text-[oklch(0.84_0.14_74)] tabular-nums leading-none'
        delay={STAMP_AT}
        role='slam'>
        {date.getDate()}
      </Beat>
      {Array.from({ length: marks }, (_, index) => (
        <TallyMark index={index} key={index} marks={marks} />
      ))}
      {busiest.matches > MAX_MARKS && (
        <Beat
          as='span'
          className='absolute top-[370px] right-4 font-primary text-[20px] text-[oklch(0.94_0.01_90/0.85)]'
          delay={tallyEnd(busiest.matches)}
          role='deco'>
          {t("ritual.day.more", { count: busiest.matches - MAX_MARKS })}
        </Beat>
      )}
    </div>
  );
};

/** Base Guardian: the day with the most matches. */
export const PageDay = ({
  story,
  busiest,
}: {
  story: RitualStory;
  busiest: Busiest;
}) => {
  const { t, i18n } = useTranslation();
  const end = tallyEnd(busiest.matches);
  const settled = Math.max(end, TALLY_AT + TALLY_MS);
  return (
    <div className='flex flex-1 flex-col gap-8'>
      <RitualHeading>{t("ritual.day.title")}</RitualHeading>
      <Beat
        className='flex flex-col gap-1.5'
        delay={STAMP_IMPACT}
        role='support'>
        <span className='font-bold font-primary text-[112px] tabular-nums leading-[0.85]'>
          <CountUp
            delay={TALLY_AT}
            duration={TALLY_MS}
            value={busiest.matches}
          />
        </span>
        <span className='text-[13px] text-[oklch(0.85_0.03_85/0.75)]'>
          {t("ritual.day.matches", { count: busiest.matches })}
        </span>
      </Beat>
      <Beat className='mt-auto' delay={settled} role='support'>
        <p className='font-primary text-[30px] capitalize leading-[0.95]'>
          {parseDay(busiest.day).toLocaleDateString(i18n.language, {
            weekday: "long",
            day: "numeric",
            month: "long",
          })}
        </p>
        <p className='mt-2 text-[13px] text-[oklch(0.85_0.03_85/0.75)]'>
          {t("ritual.day.line", {
            share: Math.round((busiest.matches / story.ritual.matches) * 100),
          })}
        </p>
      </Beat>
    </div>
  );
};
