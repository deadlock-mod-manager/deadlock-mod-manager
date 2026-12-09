import { useContext, useEffect, useState } from "react";
import { SkinModelPreview } from "@/components/wardrobe/skin-look-preview";
import type { DeadlockHero } from "@/lib/deadlock-api";
import type { RitualStory } from "@/lib/ritual/story";
import { cn } from "@/lib/utils";
import { HeroPortrait, useHeroModel } from "./hero-stage";
import {
  RitualFormatContext,
  RitualStatic,
  type RitualVars,
} from "./ritual-motion";

/**
 * When the feet hit the ground, from the model being ready: the shadow grows
 * for 120ms, then the drop takes 250ms (see ritual-land). Everything on impact
 * hangs off this.
 */
const IMPACT_MS = 370;
/** How long the glow waits for the model before the card portrait stands in. */
const MODEL_PATIENCE_MS = 6000;

const IMPACT_STYLE: RitualVars = { "--d": `${IMPACT_MS}ms` };
const NAME_STYLE: RitualVars = { "--d": "300ms" };

const BURST = Array.from({ length: 18 }, (_, orb) => {
  const angle = Math.PI + (orb / 17) * Math.PI;
  const reach = 120 + ((orb * 37) % 110);
  return {
    x: Math.round(Math.cos(angle) * reach * 1.6),
    y: Math.round(Math.sin(angle) * reach * 0.7),
    delay: IMPACT_MS + ((orb * 7) % 40),
  };
});

/** Where the hero stands: right of the text when wide, above it when tall. */
const GROUND = {
  wide: { spot: "bottom-[1%] left-[68%]", impact: "bottom-[3%] left-[68%]" },
  tall: {
    spot: "bottom-[36%] left-1/2",
    impact: "bottom-[38%] left-1/2",
  },
};

/** Souls thrown out along the ground the moment the hero lands. */
const Impact = ({ at }: { at: string }) => (
  <div className={cn("pointer-events-none absolute", at)}>
    <span
      className='ritual-shock absolute opacity-0 top-0 left-0 h-14 w-56 rounded-[50%] border-2 border-[oklch(0.92_0.1_205)] shadow-[0_0_18px_oklch(0.85_0.12_205/0.6)]'
      style={IMPACT_STYLE}
    />
    {BURST.map((orb) => {
      const style: RitualVars = {
        "--to-x": `${orb.x}px`,
        "--to-y": `${orb.y}px`,
        "--d": `${orb.delay}ms`,
      };
      return (
        <span
          className='ritual-burst absolute opacity-0 size-2 rounded-full bg-[oklch(0.95_0.08_205)] shadow-[0_0_10px_3px_oklch(0.85_0.12_205/0.7)]'
          key={`${orb.x}:${orb.y}`}
          style={style}
        />
      );
    })}
  </div>
);

/** True once the model has kept the page waiting too long, or will never load. */
const useLate = (waiting: boolean) => {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => setLate(true), MODEL_PATIENCE_MS);
    return () => window.clearTimeout(timer);
  }, [waiting]);
  return late;
};

/**
 * The hero of the year arrives: their name stands huge behind, a glow waits
 * on the ground while the model loads, then they drop in and the page shakes.
 * Exports and pages without 3D show the card portrait at its own size.
 */
export const HeroArrival = ({
  story,
  hero,
  active,
}: {
  story: RitualStory;
  hero: DeadlockHero;
  active: boolean;
}) => {
  const frozen = useContext(RitualStatic);
  const tall = useContext(RitualFormatContext) === "tall";
  const ground = GROUND[tall ? "tall" : "wide"];
  const { worn, show3d } = useHeroModel(story, hero, active);
  const [ready, setReady] = useState(false);
  const late = useLate(show3d && !ready);
  const landed = show3d && ready;
  return (
    <div
      className={cn("absolute inset-0", landed && "ritual-shake")}
      style={IMPACT_STYLE}>
      <p
        aria-hidden
        className='ritual-wipe absolute top-[16%] right-[-2%] whitespace-nowrap font-bold font-primary text-[210px] text-transparent uppercase leading-none opacity-60 [-webkit-text-stroke:1.5px_hsl(var(--primary)/0.7)]'
        style={NAME_STYLE}>
        {hero.name}
      </p>
      {(!show3d || (late && !ready)) && (
        <HeroPortrait
          className={cn(
            "ritual-land",
            tall && "right-auto bottom-[34%] left-[calc(50%-140px)]",
          )}
          hero={hero}
          story={story}
        />
      )}
      {show3d && !ready && !frozen && (
        <span
          className={cn(
            "ritual-await absolute h-10 w-64 rounded-[50%] bg-[radial-gradient(closest-side,oklch(0.9_0.1_205/0.7),transparent)]",
            ground.spot,
          )}
        />
      )}
      {show3d && (
        <div
          className={cn(
            "pointer-events-none absolute",
            tall ? "inset-x-0 top-[2%] h-[60%]" : "inset-y-0 right-0 w-[64%]",
            landed ? "ritual-land" : "opacity-0",
          )}>
          <SkinModelPreview
            hero={hero.name}
            onReadyChange={setReady}
            skin={worn}
            stage
          />
        </div>
      )}
      {landed && (
        <>
          <span
            className={cn(
              "ritual-anticipate absolute h-10 w-64 rounded-[50%] bg-[radial-gradient(closest-side,oklch(0.9_0.1_205/0.55),transparent)]",
              ground.spot,
            )}
          />
          <Impact at={ground.impact} />
          <div
            className={cn(
              "ritual-hit pointer-events-none opacity-0 absolute inset-0",
              tall
                ? "bg-[radial-gradient(70%_40%_at_50%_62%,oklch(0.98_0.02_85),transparent_70%)]"
                : "bg-[radial-gradient(55%_60%_at_68%_90%,oklch(0.98_0.02_85),transparent_70%)]",
            )}
            style={IMPACT_STYLE}
          />
        </>
      )}
    </div>
  );
};
