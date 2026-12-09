import { useContext } from "react";
import { useTranslation } from "react-i18next";
import { heroBackdrop, mainHero, type RitualStory } from "@/lib/ritual/story";
import { formatCompact } from "@/lib/stats/format";
import { cn } from "@/lib/utils";
import {
  Beat,
  RitualFormatContext,
  type RitualVars,
  stagger,
} from "../ritual-motion";

/** When the ticket has settled; the stub's lines and the stamp hang off it. */
const SETTLED_MS = 700;
const STAMP_MS = SETTLED_MS + 900;
const HOLES = 13;

const INK = "oklch(0.16 0.02 60)";
const GOLD = "oklch(0.8 0.1 82)";
// Deco corners cut off the ticket, like a punched admission stub.
const TICKET_CUT =
  "polygon(18px 0, calc(100% - 18px) 0, 100% 18px, 100% calc(100% - 18px), calc(100% - 18px) 100%, 18px 100%, 0 calc(100% - 18px), 0 18px)";
const TICKET_STYLE: RitualVars = { "--d": "0ms", clipPath: TICKET_CUT };
const STAMP_STYLE: RitualVars = { "--d": `${STAMP_MS}ms` };
/** The perforation's holes, down the tear on a wide page and across it on a phone page. */
const holeStyles = (along: "top" | "left"): RitualVars[] =>
  Array.from({ length: HOLES }, (_, hole) => ({
    [along]: `${((hole + 0.5) / HOLES) * 100}%`,
    "--d": `${stagger(hole, 400, 30, 0.9)}ms`,
  }));
const HOLES_DOWN = holeStyles("top");
const HOLES_ACROSS = holeStyles("left");

/** One line of the stub: what is counted, then the stamped number. */
const StubLine = ({
  label,
  value,
  index,
}: {
  label: string;
  value: string;
  index: number;
}) => (
  <Beat
    className='flex items-baseline justify-between gap-3 border-[oklch(0.8_0.1_82/0.25)] border-b py-1.5'
    delay={stagger(index, SETTLED_MS)}
    role='support'>
    <span className='font-mono text-[9px] text-[oklch(0.85_0.04_85/0.7)] uppercase tracking-[0.2em]'>
      {label}
    </span>
    <span className='font-bold font-primary text-[22px] tabular-nums leading-none'>
      {value}
    </span>
  </Beat>
);

/**
 * The end card, made to be shared: an admission ticket to the year's ritual.
 * The main hero's art on the ticket, the year's numbers stamped on the stub,
 * and ADMITTED struck across it last. The player's name is never printed.
 */
export const PageTicket = ({ story }: { story: RitualStory }) => {
  const { t } = useTranslation();
  const { ritual, moments, arsenal, heroesById, period } = story;
  const tall = useContext(RitualFormatContext) === "tall";
  const main = mainHero(ritual);
  const hero = heroesById.get(main?.heroId ?? -1);
  const backdrop = heroBackdrop(hero);
  const lines: [string, string][] = [
    [t("ritual.ticket.hours"), String(Math.round(ritual.seconds / 3600))],
    [t("ritual.ticket.souls"), formatCompact(ritual.souls, 1)],
    [
      t("ritual.ticket.won"),
      `${Math.round((ritual.wins / Math.max(1, ritual.matches)) * 100)}%`,
    ],
    [t("ritual.ticket.streak"), String(moments.longestWinStreak)],
    [t("ritual.ticket.mods"), String(arsenal.installed)],
  ];
  return (
    <div className='flex flex-1 items-center justify-center'>
      <div
        className={cn(
          "ritual-ticket relative flex shrink-0",
          // Stood upright on a phone page: the stub tears off below instead of beside.
          tall ? "w-[440px] flex-col" : "h-[392px] w-[852px]",
        )}
        style={TICKET_STYLE}>
        <div
          className={cn(
            "relative flex flex-1 flex-col overflow-hidden px-9 py-8",
            tall && "h-[420px] flex-none",
          )}
          style={{ backgroundColor: INK }}>
          {backdrop && (
            <div
              aria-hidden
              className='ritual-drift absolute inset-y-0 right-[-8%] w-[72%] bg-cover bg-right opacity-90 mix-blend-lighten [mask-image:linear-gradient(90deg,transparent,black_45%)]'
              style={{ backgroundImage: `url(${backdrop})` }}
            />
          )}
          <div
            aria-hidden
            className='pointer-events-none absolute inset-3 border border-[oklch(0.8_0.1_82/0.55)]'
          />
          <div
            aria-hidden
            className='pointer-events-none absolute inset-[18px] border border-[oklch(0.8_0.1_82/0.25)]'
          />
          <Beat
            className='relative flex items-center gap-3'
            delay={200}
            role='deco'>
            <span className='h-px w-8 bg-primary' />
            <span className='font-semibold text-[10px] text-primary uppercase tracking-[0.5em]'>
              {t("ritual.ticket.admit")}
            </span>
            <span className='h-px w-8 bg-primary' />
          </Beat>
          <Beat className='relative mt-3' delay={280} role='lead'>
            <h2 className='font-bold font-primary text-[46px] leading-[0.9]'>
              {t("ritual.title")}
            </h2>
            <p className='mt-2 font-mono text-[11px] text-[oklch(0.85_0.04_85/0.75)] uppercase tracking-[0.3em]'>
              {period}
            </p>
          </Beat>
          <div className='relative mt-auto flex flex-col gap-1'>
            <Beat delay={SETTLED_MS - 100} role='support'>
              <span className='font-mono text-[9px] text-[oklch(0.85_0.04_85/0.7)] uppercase tracking-[0.3em]'>
                {t("ritual.ticket.main")}
              </span>
            </Beat>
            <Beat delay={SETTLED_MS} role='slam'>
              <p className='font-bold font-primary text-[64px] uppercase leading-[0.85]'>
                {hero?.name}
              </p>
            </Beat>
            <Beat delay={SETTLED_MS + 120} role='support'>
              <p className='text-[12px] text-[oklch(0.85_0.04_85/0.8)]'>
                {t("ritual.ticket.mainLine", { count: main?.matches ?? 0 })}
              </p>
            </Beat>
          </div>
        </div>

        <div
          aria-hidden
          className={cn(
            "relative border-[oklch(0.8_0.1_82/0.6)] border-dashed",
            tall ? "h-0 border-t-2" : "w-0 border-l-2",
          )}>
          {(tall ? HOLES_ACROSS : HOLES_DOWN).map((style, hole) => (
            <span
              className={cn(
                "ritual-pop absolute size-2 rounded-full bg-[oklch(0.08_0.01_60)]",
                tall ? "top-[-5px]" : "left-[-5px]",
              )}
              // oxlint-disable-next-line react/no-array-index-key -- the holes are evenly spaced; their place is their identity
              key={hole}
              style={style}
            />
          ))}
        </div>

        <div
          className={cn(
            "relative flex flex-col px-6 py-8",
            tall ? "w-full" : "w-[236px]",
          )}
          style={{ backgroundColor: "oklch(0.2 0.03 65)" }}>
          <Beat delay={SETTLED_MS - 150} role='support'>
            <span className='font-mono text-[9px] text-[oklch(0.85_0.04_85/0.7)] uppercase tracking-[0.3em]'>
              {t("ritual.ticket.serial")}
            </span>
          </Beat>
          <Beat delay={SETTLED_MS - 80} role='slam'>
            <p
              className='font-bold font-primary text-[52px] tabular-nums leading-none'
              style={{ color: GOLD }}>
              {String(ritual.matches).padStart(4, "0")}
            </p>
          </Beat>
          <span className='mb-2 font-mono text-[9px] text-[oklch(0.85_0.04_85/0.6)] uppercase tracking-[0.2em]'>
            {t("ritual.ticket.matches")}
          </span>
          <div className='flex flex-col'>
            {lines.map(([label, value], index) => (
              <StubLine
                index={index + 1}
                key={label}
                label={label}
                value={value}
              />
            ))}
          </div>
        </div>

        <div
          aria-hidden
          className='pointer-events-none absolute right-[70px] bottom-[64px] rotate-[-14deg]'>
          <div
            className='ritual-slam rounded-sm border-[3px] border-[oklch(0.55_0.2_25/0.85)] px-3 py-1 font-bold font-primary text-[30px] text-[oklch(0.6_0.2_25/0.85)] uppercase tracking-[0.15em] mix-blend-screen'
            style={STAMP_STYLE}>
            {t("ritual.ticket.stamp")}
          </div>
        </div>
      </div>
    </div>
  );
};
