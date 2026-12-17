import { useTranslation } from "react-i18next";
import { mainHero, type RitualStory, rimNotches } from "@/lib/ritual/story";
import { formatCompact } from "@/lib/stats/format";
import { Beat, type RitualVars, stagger } from "../ritual-motion";
import { HEADING_MS } from "../text-columns";

const SIZE = 440;
const CENTER = SIZE / 2;
const RIM_OUTER = 208;
const RIM_INNER = 190;
const ENGRAVING = 168;
const NOTCHES_FROM_MS = 900;
const NOTCHES_SPAN_MS = 1800;
// About as many as the rim shows apart at the thinnest stroke.
const MAX_NOTCHES = 360;
const FLIP_STYLE: RitualVars = { "--d": "150ms" };
const SHEEN_STYLE: RitualVars = { "--d": "1500ms" };

const polar = (radius: number, turn: number) => {
  const angle = turn * 2 * Math.PI - Math.PI / 2;
  return {
    x: CENTER + Math.cos(angle) * radius,
    y: CENTER + Math.sin(angle) * radius,
  };
};

/**
 * Patron: a brass token struck for the year. Every match is a notch on the
 * rim, gold when it was won; the year's numbers are engraved around the face.
 */
export const TokenArt = ({ story }: { story: RitualStory }) => {
  const { t } = useTranslation();
  const { ritual, moments, heroesById, period } = story;
  const main = mainHero(ritual);
  const heroName = heroesById.get(main?.heroId ?? -1)?.name ?? "";
  const results = rimNotches(moments.results, MAX_NOTCHES);
  const engraving = [
    t("ritual.token.matches", { count: ritual.matches }),
    t("ritual.token.hours", { count: Math.round(ritual.seconds / 3600) }),
    t("ritual.token.souls", { souls: formatCompact(ritual.souls, 1) }),
    t("ritual.token.streak", { count: moments.longestWinStreak }),
  ].join("  ◆  ");
  return (
    <div
      aria-hidden
      className='absolute inset-0 flex items-center justify-center pl-[14%] [perspective:900px]'>
      <div
        className='ritual-flip relative'
        data-ritual-turn='anchor'
        style={{ ...FLIP_STYLE, width: SIZE, height: SIZE }}>
        <svg
          className='absolute inset-0 drop-shadow-[0_20px_40px_oklch(0.1_0.02_70/0.8)]'
          height={SIZE}
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          width={SIZE}>
          <defs>
            <radialGradient cx='38%' cy='32%' id='ritual-brass' r='75%'>
              <stop offset='0' stopColor='oklch(0.72 0.1 80)' />
              <stop offset='0.55' stopColor='oklch(0.48 0.08 70)' />
              <stop offset='1' stopColor='oklch(0.3 0.05 60)' />
            </radialGradient>
            <path
              d={`M${CENTER - ENGRAVING},${CENTER} a${ENGRAVING},${ENGRAVING} 0 1 1 ${ENGRAVING * 2},0 a${ENGRAVING},${ENGRAVING} 0 1 1 -${ENGRAVING * 2},0`}
              id='ritual-engraving'
            />
            <clipPath id='ritual-face'>
              <circle cx={CENTER} cy={CENTER} r={RIM_OUTER + 8} />
            </clipPath>
          </defs>
          <circle
            cx={CENTER}
            cy={CENTER}
            fill='url(#ritual-brass)'
            r={RIM_OUTER + 8}
          />
          <circle
            cx={CENTER}
            cy={CENTER}
            fill='oklch(0.2 0.03 60)'
            r={RIM_INNER - 6}
            stroke='oklch(0.75 0.1 82)'
            strokeWidth={1.5}
          />
          {Array.from({ length: 36 }, (_, ray) => {
            const from = polar(52, ray / 36);
            const to = polar(ray % 2 ? 120 : 140, ray / 36);
            return (
              <line
                key={ray}
                stroke='oklch(0.7 0.09 80 / 0.35)'
                strokeWidth={1}
                x1={from.x}
                x2={to.x}
                y1={from.y}
                y2={to.y}
              />
            );
          })}
          {results.map((won, index) => {
            const turn = (index + 0.5) / results.length;
            const outer = polar(RIM_OUTER, turn);
            const inner = polar(RIM_INNER, turn);
            const style: RitualVars = {
              "--d": `${NOTCHES_FROM_MS + (index / results.length) * NOTCHES_SPAN_MS}ms`,
            };
            return (
              <line
                className='ritual-groove'
                // oxlint-disable-next-line react/no-array-index-key -- a result is only a win or a loss; its place in the year is its identity
                key={index}
                pathLength={1}
                stroke={won ? "oklch(0.92 0.12 88)" : "oklch(0.24 0.03 60)"}
                strokeDasharray={1}
                strokeLinecap='round'
                strokeWidth={Math.max(1.5, Math.min(5, 700 / results.length))}
                style={style}
                x1={outer.x}
                x2={inner.x}
                y1={outer.y}
                y2={inner.y}
              />
            );
          })}
          <text
            className='fill-[oklch(0.82_0.08_82)] font-mono'
            fontSize={11}
            letterSpacing={2.5}>
            <textPath
              href='#ritual-engraving'
              startOffset='25%'
              textAnchor='middle'>
              {engraving.toUpperCase()}
            </textPath>
          </text>
          <circle
            cx={CENTER}
            cy={CENTER}
            fill='oklch(0.26 0.06 65)'
            r={64}
            stroke='oklch(0.75 0.1 82)'
          />
          <text
            className='fill-[oklch(0.93_0.06_85)] font-bold font-primary'
            fontSize={heroName.length > 7 ? 26 : 34}
            textAnchor='middle'
            x={CENTER}
            y={CENTER + 4}>
            {heroName.toUpperCase()}
          </text>
          <text
            className='fill-[oklch(0.8_0.08_82)] font-mono'
            fontSize={10}
            letterSpacing={3}
            textAnchor='middle'
            x={CENTER}
            y={CENTER + 26}>
            {period.toUpperCase()}
          </text>
          <g clipPath='url(#ritual-face)'>
            <rect
              className='ritual-sheen'
              fill='oklch(1 0 0 / 0.22)'
              height={SIZE * 1.6}
              style={SHEEN_STYLE}
              width={70}
              x={0}
              y={-SIZE * 0.3}
            />
          </g>
        </svg>
      </div>
    </div>
  );
};

/** The closing words beside the token. */
export const PageToken = ({ story }: { story: RitualStory }) => {
  const { t } = useTranslation();
  return (
    <div className='flex flex-1 flex-col'>
      <Beat
        as='p'
        className='font-semibold text-[11px] text-primary uppercase tracking-[0.4em]'
        delay={stagger(0, HEADING_MS)}
        role='deco'>
        {story.period}
      </Beat>
      <Beat delay={stagger(1, HEADING_MS)} role='lead'>
        <h2 className='mt-2 font-bold font-primary text-[56px] leading-[0.88]'>
          {t("ritual.token.title")}
        </h2>
      </Beat>
      <Beat
        as='p'
        className='mt-auto max-w-[300px] text-[15px] leading-snug'
        delay={stagger(0, NOTCHES_FROM_MS)}
        role='support'>
        {t(
          story.moments.results.length > MAX_NOTCHES
            ? "ritual.token.legendGrouped"
            : "ritual.token.legend",
        )}
      </Beat>
    </div>
  );
};
