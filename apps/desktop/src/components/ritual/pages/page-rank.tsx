import { useTranslation } from "react-i18next";
import type { RitualStory } from "@/lib/ritual/story";
import { rankLabel, resolveRank } from "@/lib/stats/api";
import { RitualHeading } from "../ritual-figure";
import { Beat, type RitualVars } from "../ritual-motion";
import { SLAM_IMPACT_MS } from "../text-columns";

type Rank = NonNullable<RitualStory["moments"]["rank"]>;

const OLD_IN_MS = 250;
const LINE_FROM_MS = 1000;
const LINE_MS = 500;
const IMPACT_MS = LINE_FROM_MS + LINE_MS;
// Started this early, the slam hits as the line arrives.
const SLAM_MS = IMPACT_MS - SLAM_IMPACT_MS;
const OLD_SIZE = 96;
const NEW_SIZE = 180;
const OLD_STYLE: RitualVars = { "--d": `${OLD_IN_MS}ms` };
const LINE_STYLE: RitualVars = {
  "--d": `${LINE_FROM_MS}ms`,
  "--dur": `${LINE_MS}ms`,
  // Accelerates into the badge, so it arrives on the impact.
  animationTimingFunction: "cubic-bezier(0.55, 0, 1, 0.45)",
};
const FLARE_STYLE: RitualVars = { "--d": `${IMPACT_MS}ms` };

/** The new badge sits higher when the rank climbed, lower when it fell. */
const placement = (rank: Rank) => {
  const rise = Math.sign(rank.last - rank.first) * 100;
  return { from: { x: 190, y: 270 + rise }, to: { x: 390, y: 270 - rise } };
};

const lineStyle = (rank: Rank): RitualVars => {
  const { from, to } = placement(rank);
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const length =
    Math.hypot(to.x - from.x, to.y - from.y) - OLD_SIZE / 2 - NEW_SIZE / 2;
  return {
    left: from.x + Math.cos(angle) * (OLD_SIZE / 2),
    top: from.y + Math.sin(angle) * (OLD_SIZE / 2),
    width: length,
    transform: `rotate(${angle}rad)`,
    transformOrigin: "left center",
  };
};

/** Patron: the old badge steps back, a line runs to the new one and it lands. */
export const RankArt = ({
  story,
  rank,
}: {
  story: RitualStory;
  rank: Rank;
}) => {
  const before = resolveRank(rank.first, story.rankAssets).image;
  const after = resolveRank(rank.last, story.rankAssets).image;
  if (!before || !after) return null;
  const { from, to } = placement(rank);
  return (
    <div aria-hidden className='absolute inset-0'>
      <span
        className='absolute -translate-x-1/2 -translate-y-1/2'
        style={{ left: from.x, top: from.y }}>
        <img
          alt=''
          className='ritual-rank-recede block object-contain'
          height={OLD_SIZE}
          src={before}
          style={OLD_STYLE}
          width={OLD_SIZE}
        />
      </span>
      <span className='absolute h-px' style={lineStyle(rank)}>
        <span
          className='ritual-streak-lane block size-full bg-primary shadow-[0_0_8px_hsl(var(--primary)/0.6)]'
          style={LINE_STYLE}
        />
      </span>
      <div
        className='absolute -translate-x-1/2 -translate-y-1/2'
        style={{ left: to.x, top: to.y }}>
        <Beat className='absolute -inset-5' delay={150} role='deco'>
          <span className='block size-full rounded-full border border-primary/35' />
        </Beat>
        <span
          className='ritual-streak-flare absolute -inset-16 rounded-full bg-[radial-gradient(closest-side,oklch(0.9_0.1_205/0.7),transparent)]'
          style={FLARE_STYLE}
        />
        <Beat delay={SLAM_MS} role='slam'>
          <img
            alt=''
            className='block object-contain drop-shadow-[0_10px_30px_oklch(0.1_0.02_70/0.8)]'
            height={NEW_SIZE}
            src={after}
            width={NEW_SIZE}
          />
        </Beat>
      </div>
    </div>
  );
};

/** Patron: where the rank started and where it stands. */
export const PageRank = ({
  story,
  rank,
}: {
  story: RitualStory;
  rank: Rank;
}) => {
  const { t } = useTranslation();
  const before = rankLabel(rank.first, story.rankAssets);
  const after = rankLabel(rank.last, story.rankAssets);
  return (
    <div className='flex flex-1 flex-col gap-8'>
      <RitualHeading>
        {t(
          rank.last > rank.first
            ? "ritual.rank.climbed"
            : rank.last === rank.first
              ? "ritual.rank.held"
              : "ritual.rank.fell",
        )}
      </RitualHeading>
      <div className='mt-auto flex flex-col gap-3'>
        {before && (
          <Beat
            as='p'
            className='text-[15px] text-[oklch(0.85_0.03_85/0.6)]'
            delay={OLD_IN_MS}
            role='support'>
            {before}
          </Beat>
        )}
        {after && (
          <Beat
            as='p'
            className='font-bold font-primary text-[48px] leading-none'
            delay={IMPACT_MS}
            role='support'>
            {after}
          </Beat>
        )}
      </div>
    </div>
  );
};
