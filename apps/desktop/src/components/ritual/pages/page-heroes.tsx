import { useContext } from "react";
import { useTranslation } from "react-i18next";
import { HeroIcon } from "@/components/heroes/hero-icon";
import type { RitualStory } from "@/lib/ritual/story";
import { formatCompact } from "@/lib/stats/format";
import { cn } from "@/lib/utils";
import { RitualHeading } from "../ritual-figure";
import {
  Beat,
  CountUp,
  RitualFormatContext,
  type RitualVars,
  stagger,
} from "../ritual-motion";
import { SLAM_IMPACT_MS } from "../text-columns";

const SHOWN = 5;

const LEAD_START = 300;
const LEAD_RISE = 900;
/** The ease-out rise reads as landed at ~55% of its run. */
const LANDED = 0.55;
const LEAD_SETTLE = LEAD_START + Math.round(LEAD_RISE * LANDED);
const RISE = 700;

/** The lead rises alone first; the rest follow once it is well under way. */
const riseDelay = (rank: number) =>
  rank === 0 ? LEAD_START : stagger(rank - 1, LEAD_START + 220, 80);
const riseDuration = (rank: number) => (rank === 0 ? LEAD_RISE : RISE);
const settleAt = (rank: number) =>
  riseDelay(rank) + Math.round(riseDuration(rank) * LANDED);

const GROUND = 72;
/** The lead pillar's height; the phone shape's art is shorter, so its pillars are too. */
const TALLEST = { wide: 330, tall: 250 };
/** Pillar centers by rank: the lead in the middle, the rest flanking it outward. */
const CENTERS = [322, 246, 398, 170, 474];

/** Walker: the hero who gathered the most souls, slammed in as its pillar lands. */
export const PageHeroes = ({ story }: { story: RitualStory }) => {
  const { t } = useTranslation();
  const lead = story.ritual.heroes[0];
  const name = story.heroesById.get(lead?.heroId ?? -1)?.name ?? "";
  return (
    <div className='flex flex-1 flex-col gap-6'>
      <RitualHeading>{t("ritual.heroes.title")}</RitualHeading>
      {lead && (
        <div className='mt-auto flex flex-col gap-1.5'>
          <Beat
            className='font-primary text-[22px] text-[oklch(0.85_0.09_85)]'
            delay={LEAD_START}
            role='support'>
            {name}
          </Beat>
          <Beat
            className='font-bold font-primary text-[104px] tabular-nums leading-[0.85] text-[oklch(0.93_0.08_205)]'
            delay={LEAD_SETTLE - SLAM_IMPACT_MS}
            role='slam'>
            <CountUp
              delay={LEAD_SETTLE - SLAM_IMPACT_MS}
              duration={700}
              format={(souls) => formatCompact(souls, 1)}
              value={lead.souls}
            />
          </Beat>
          <Beat
            as='p'
            className='text-[15px] text-[oklch(0.85_0.03_85/0.75)]'
            delay={LEAD_SETTLE + 300}
            role='support'>
            {t("ritual.heroes.lead", { count: lead.matches })}
          </Beat>
        </div>
      )}
    </div>
  );
};

/** Pillars of soul light rising from the ground, each as tall as its hero's souls. */
export const HeroesArt = ({ story }: { story: RitualStory }) => {
  const heroes = story.ritual.heroes.slice(0, SHOWN);
  const top = heroes[0]?.souls || 1;
  const tallest = TALLEST[useContext(RitualFormatContext)];
  return (
    <div aria-hidden className='absolute inset-0'>
      <div
        className='ritual-deco absolute inset-x-0 h-px bg-[linear-gradient(90deg,transparent,oklch(0.85_0.09_85/0.6)_25%,oklch(0.85_0.09_85/0.6)_85%,transparent)]'
        style={groundStyle}
      />
      <div
        className='ritual-heroes-flare absolute -ml-20 h-6 w-40 rounded-full bg-[radial-gradient(closest-side,oklch(0.9_0.1_205/0.8),transparent)]'
        style={flareStyle}
      />
      {heroes.map((entry, rank) => {
        const height = Math.max(24, (tallest * entry.souls) / top);
        const lead = rank === 0;
        const width = lead ? 64 : 46;
        const pillarStyle: RitualVars = {
          left: (CENTERS[rank] ?? 0) - width / 2,
          bottom: GROUND,
          width,
          height,
          "--d": `${riseDelay(rank)}ms`,
          "--rise": `${riseDuration(rank)}ms`,
        };
        const capStyle: RitualVars = {
          left: CENTERS[rank] ?? 0,
          bottom: GROUND + height + 8,
        };
        return (
          <div key={entry.heroId}>
            <div
              className={cn(
                "ritual-heroes-pillar absolute border-[oklch(0.85_0.09_85)] border-t-2",
                lead
                  ? "bg-[linear-gradient(to_top,oklch(0.9_0.1_205/0.08),oklch(0.9_0.1_205/0.6))] shadow-[0_0_28px_oklch(0.9_0.1_205/0.45)]"
                  : "bg-[linear-gradient(to_top,oklch(0.9_0.1_205/0.04),oklch(0.9_0.1_205/0.35))] shadow-[0_0_16px_oklch(0.9_0.1_205/0.25)]",
              )}
              style={pillarStyle}>
              <span className='absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-[oklch(0.95_0.06_205/0.7)]' />
            </div>
            <div className='absolute -translate-x-1/2' style={capStyle}>
              <Beat
                className='flex flex-col items-center gap-1'
                delay={settleAt(rank) - 80}
                role='pop'>
                <HeroIcon
                  className={cn(
                    "rounded-[3px] ring-1 ring-[oklch(0.85_0.09_85/0.7)]",
                    lead ? "h-11 w-11" : "h-9 w-9",
                  )}
                  hero={story.heroesById.get(entry.heroId)?.name ?? ""}
                />
                <span className='font-primary text-[13px] tabular-nums text-[oklch(0.93_0.08_205)]'>
                  {formatCompact(entry.souls, 1)}
                </span>
              </Beat>
            </div>
          </div>
        );
      })}
    </div>
  );
};

const flareStyle: RitualVars = {
  left: CENTERS[0] ?? 0,
  bottom: GROUND - 12,
  "--d": `${LEAD_SETTLE - 60}ms`,
};

const groundStyle: RitualVars = { bottom: GROUND, "--d": "150ms" };
