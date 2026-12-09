import { useContext } from "react";
import { useTranslation } from "react-i18next";
import { WardrobeLookImage } from "@/components/wardrobe/wardrobe-look-image";
import { type RitualStory, shownLooks } from "@/lib/ritual/story";
import { cn } from "@/lib/utils";
import { LookRender } from "../look-render";
import { RitualHeading } from "../ritual-figure";
import {
  Beat,
  RitualFormatContext,
  type RitualVars,
  stagger,
} from "../ritual-motion";

const CURTAINS_FROM_MS = 300;
const CURTAIN_MS = 800;
// The plate lands as the curtain settles.
const PLATE_AT = CURTAIN_MS * 0.7;

const CURTAIN =
  "ritual-look-curtain absolute inset-y-0 w-1/2 bg-[repeating-linear-gradient(90deg,oklch(0.2_0.06_255)_0_6px,oklch(0.28_0.08_255)_6px_14px,oklch(0.22_0.06_255)_14px_18px)]";
const ARCH = "rounded-t-[999px]";

type Look = ReturnType<typeof shownLooks>[number];

/** A dressing-room mirror: the hero in their worn skin, behind curtains that open at `opens`. */
const Mirror = ({
  look,
  opens,
  className,
}: {
  look: Look;
  opens: number;
  className?: string;
}) => {
  const opening: RitualVars = { "--d": `${opens}ms` };
  return (
    <div
      className={cn(
        "relative min-h-0 border-2 border-[oklch(0.78_0.1_82/0.8)] p-1.5",
        ARCH,
        className,
      )}>
      <div
        className={cn(
          "relative h-full w-full overflow-hidden border border-[oklch(0.78_0.1_82/0.35)]",
          ARCH,
        )}>
        <div
          className='ritual-look-unveil relative h-full w-full'
          style={opening}>
          {/* GameBanana covers are landscape collages; the hero's card frames every mirror. */}
          <WardrobeLookImage
            className='h-full w-full'
            defaultArt='card'
            hero={look.hero}
            mod={null}
          />
          <LookRender look={look} />
        </div>
        <span
          aria-hidden
          className='absolute inset-0 bg-[oklch(0.3_0.08_250)] opacity-25 mix-blend-color'
        />
        <span
          aria-hidden
          className='absolute inset-0 shadow-[inset_0_0_40px_12px_oklch(0.12_0.03_250/0.85)]'
        />
        <span
          aria-hidden
          className={`${CURTAIN} left-0 -translate-x-full border-r-2 border-r-[oklch(0.78_0.1_82)]`}
          style={opening}
        />
        <span
          aria-hidden
          className={`${CURTAIN} right-0 translate-x-full border-l-2 border-l-[oklch(0.78_0.1_82)]`}
          style={opening}
        />
      </div>
    </div>
  );
};

/** The mirror's plate: hero, the skin they wear (never an NSFW one's name), how many they own. */
const Plate = ({
  look,
  delay,
  lead,
  align = "center",
  clamp = true,
}: {
  look: Look;
  delay: number;
  lead: boolean;
  align?: "center" | "start";
  clamp?: boolean;
}) => {
  const { t } = useTranslation();
  const worn = look.worn?.isNSFW ? null : look.worn;
  return (
    <Beat
      as='span'
      className={cn(
        "flex flex-col",
        align === "center"
          ? "w-full items-center text-center"
          : "items-start text-left",
      )}
      delay={delay}
      role='support'>
      <span
        className={cn(
          "font-bold font-primary leading-none",
          lead ? "text-[24px]" : "text-[18px]",
        )}>
        {look.hero}
      </span>
      <span
        className={cn(
          "mt-1 max-w-full text-[11px] leading-tight",
          clamp && "line-clamp-2 min-h-[2lh]",
          worn ? "text-primary" : "text-[oklch(0.85_0.03_85/0.55)]",
        )}>
        {worn?.name ??
          t(look.worn ? "ritual.look.private" : "ritual.look.base")}
      </span>
      <span className='mt-0.5 font-mono text-[9px] text-[oklch(0.85_0.03_85/0.5)] uppercase tracking-[0.2em]'>
        {t("ritual.look.skins", { count: look.skins })}
      </span>
    </Beat>
  );
};

/** Side by side, the most dressed one tallest. */
const WideLooks = ({ looks }: { looks: Look[] }) => (
  <ol className='flex min-h-0 flex-1 items-end justify-center gap-4'>
    {looks.map((look, index) => {
      const opens = stagger(index, CURTAINS_FROM_MS);
      const lead = index === 0;
      return (
        <li
          className={cn(
            "flex min-h-0 flex-col items-center gap-2",
            lead
              ? "h-full max-w-[300px] flex-[1.35]"
              : "h-[88%] max-w-[220px] flex-1",
          )}
          key={look.hero}>
          <Mirror className='w-full flex-1' look={look} opens={opens} />
          <Plate delay={opens + PLATE_AT} lead={lead} look={look} />
        </li>
      );
    })}
  </ol>
);

/**
 * A phone page is too narrow for four mirrors abreast: the most dressed one
 * stands alone with its plate beside it, the others in a row beneath.
 */
const TallLooks = ({ looks }: { looks: Look[] }) => {
  const [lead, ...rest] = looks;
  if (!lead) return null;
  const restFrom = CURTAINS_FROM_MS + CURTAIN_MS * 0.6;
  return (
    <ol className='flex flex-col gap-7'>
      <li className='flex items-end gap-5'>
        <Mirror
          className='h-[380px] w-[260px] shrink-0'
          look={lead}
          opens={CURTAINS_FROM_MS}
        />
        <div className='mb-2 min-w-0'>
          <Plate
            align='start'
            clamp={false}
            delay={CURTAINS_FROM_MS + PLATE_AT}
            lead
            look={lead}
          />
        </div>
      </li>
      {rest.length > 0 && (
        <li>
          <ol className='flex justify-center gap-4'>
            {rest.map((look, index) => {
              const opens = stagger(index, restFrom);
              return (
                <li
                  className='flex w-[145px] flex-col items-center gap-2'
                  key={look.hero}>
                  <Mirror
                    className='h-[250px] w-full'
                    look={look}
                    opens={opens}
                  />
                  <Plate delay={opens + PLATE_AT} lead={false} look={look} />
                </li>
              );
            })}
          </ol>
        </li>
      )}
    </ol>
  );
};

/**
 * Guardian: the heroes with the most skins, each in a dressing-room mirror
 * wearing the skin they have on now; the most dressed one stands out.
 * Exports never show an NSFW skin.
 */
export const PageLook = ({ story }: { story: RitualStory }) => {
  const { t } = useTranslation();
  const tall = useContext(RitualFormatContext) === "tall";
  const looks = shownLooks(story);
  return (
    <div className='flex flex-1 flex-col gap-4'>
      <RitualHeading>{t("ritual.look.title")}</RitualHeading>
      {tall ? <TallLooks looks={looks} /> : <WideLooks looks={looks} />}
    </div>
  );
};
