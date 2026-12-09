import { useTranslation } from "react-i18next";
import type { RitualStory } from "@/lib/ritual/story";
import { RitualFigure, RitualHeading } from "../ritual-figure";
import { Beat, CountUp, Reveal } from "../ritual-motion";
import { POP_PEAK_MS } from "../text-columns";

const COLUMNS = 6;
const SLOTS = COLUMNS * 6;
const COUNT_FROM_MS = 400;
const COUNT_MS = 850;
const COUNT_END_MS = COUNT_FROM_MS + COUNT_MS;

/**
 * When a slot fills: the moment the count passes its share's midpoint,
 * inverting the count's ease-out quart so the two never drift apart.
 */
const fillAt = (slot: number, filled: number) =>
  Math.max(
    0,
    Math.round(
      COUNT_FROM_MS +
        COUNT_MS * (1 - (1 - (slot + 0.5) / filled) ** 0.25) -
        POP_PEAK_MS,
    ),
  );

/** Guardian: a brass ledger of slots, filled one by one as the count rises. */
export const ArsenalLedger = ({ story }: { story: RitualStory }) => {
  const { t } = useTranslation();
  const { installed } = story.arsenal;
  const filled = Math.min(installed, SLOTS);
  const overflow = installed - filled;
  return (
    <div aria-hidden className='absolute inset-0'>
      <div className='absolute top-1/2 right-10 -translate-y-1/2'>
        <Beat
          className='relative rounded-[3px] border border-[oklch(0.78_0.1_82/0.6)] bg-[oklch(0.15_0.03_250/0.85)] p-5 shadow-[0_24px_48px_oklch(0.08_0.02_250/0.7)]'
          delay={150}
          role='support'>
          <div className='absolute inset-1.5 rounded-[2px] border border-[oklch(0.78_0.1_82/0.25)]' />
          <ol className='relative grid grid-cols-6 gap-2.5'>
            {Array.from({ length: SLOTS }, (_, slot) => (
              <li
                className='flex size-11 items-center justify-center rounded-[2px] border border-[oklch(0.78_0.1_82/0.22)] bg-[oklch(0.11_0.02_250)] shadow-[inset_0_2px_6px_oklch(0.05_0.01_250/0.9)]'
                data-ritual-turn={slot === 0 ? "anchor" : undefined}
                key={slot}>
                {slot < filled && (
                  <Beat as='span' delay={fillAt(slot, filled)} role='pop'>
                    <span className='block size-4 rotate-45 border border-[oklch(0.95_0.08_88)] bg-gradient-to-br from-[oklch(0.88_0.12_85)] to-[oklch(0.55_0.1_70)] shadow-[0_0_10px_2px_oklch(0.85_0.13_80/0.45)]' />
                  </Beat>
                )}
              </li>
            ))}
          </ol>
          {overflow > 0 && (
            <Beat
              as='p'
              className='mt-4 text-center font-mono text-[13px] text-[oklch(0.88_0.1_85)] uppercase tracking-[0.3em]'
              delay={COUNT_END_MS - POP_PEAK_MS}
              role='pop'>
              {t("ritual.arsenal.more", { count: overflow })}
            </Beat>
          )}
        </Beat>
      </div>
    </div>
  );
};

/** Guardian: the library, the part of the year only the mod manager knows. */
export const PageArsenal = ({ story }: { story: RitualStory }) => {
  const { t } = useTranslation();
  const { arsenal } = story;
  const skins = arsenal.looks.reduce((sum, look) => sum + look.skins, 0);
  return (
    <div className='flex flex-1 flex-col gap-8'>
      <RitualHeading>{t("ritual.arsenal.title")}</RitualHeading>
      <Beat className='flex flex-col gap-1.5' delay={COUNT_FROM_MS} role='slam'>
        <span className='font-bold font-primary text-[112px] tabular-nums leading-[0.85]'>
          <CountUp
            delay={COUNT_FROM_MS}
            duration={COUNT_MS}
            value={arsenal.installed}
          />
        </span>
        <span className='text-[13px] text-[oklch(0.85_0.03_85/0.75)]'>
          {t("ritual.arsenal.installed")}
        </span>
      </Beat>
      <RitualFigure
        delay={COUNT_END_MS + 150}
        label={t("ritual.arsenal.skinsOn", { count: arsenal.looks.length })}
        size='xl'
        value={skins}
      />
      <Reveal className='mt-auto' delay={COUNT_END_MS + 450}>
        <p className='text-[15px] leading-snug'>
          {t(
            arsenal.looks.length === 1
              ? "ritual.arsenal.lineSingle"
              : "ritual.arsenal.line",
            { hero: arsenal.looks[0]?.hero ?? "" },
          )}
        </p>
      </Reveal>
    </div>
  );
};
