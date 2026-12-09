import { useContext, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { SkinModelPreview } from "@/components/wardrobe/skin-look-preview";
import type { DeadlockHero } from "@/lib/deadlock-api";
import { mainHero, type RitualStory } from "@/lib/ritual/story";
import { cn } from "@/lib/utils";
import { HeroPortrait, ModelLayer, useHeroModel } from "../hero-stage";
import {
  Beat,
  RitualClockContext,
  RitualFormatContext,
  RitualStatic,
  type RitualVars,
} from "../ritual-motion";
import { SLAM_IMPACT_MS } from "../text-columns";

/** When the smoke parts and the hero shows; the name lands with it. */
const REVEAL_MS = 1800;

// The souls that gather into the silhouette, from all around the stage.
const GATHERING = Array.from({ length: 22 }, (_, orb) => {
  const angle = (orb / 22) * Math.PI * 2;
  const reach = 210 + ((orb * 41) % 90);
  return {
    x: Math.round(Math.cos(angle) * reach),
    y: Math.round(Math.sin(angle) * reach),
    delay: (orb * 47) % 500,
  };
});

// The silhouette forms while the souls gather.
const SILHOUETTE_STYLE: RitualVars = {
  "--d": "200ms",
  animationDuration: "1400ms",
};

const SMOKE = [
  { at: "35% 40%", o: 0.75, d: 0 },
  { at: "65% 70%", o: 0.6, d: 150 },
  { at: "50% 20%", o: 0.5, d: 300 },
];

/** The hero who won the player the most besides their main, or null when no other hero won. */
export const revealHero = (story: RitualStory) => {
  const main = mainHero(story.ritual);
  return (
    story.ritual.heroes
      .filter((hero) => hero.wins > 0 && hero.heroId !== main?.heroId)
      .sort((a, b) => b.wins - a.wins)[0] ?? null
  );
};

const useRevealed = (frozen: boolean) => {
  const clock = useContext(RitualClockContext);
  const [revealed, setRevealed] = useState(frozen);
  useEffect(() => {
    if (frozen) return;
    const timer = clock.after(REVEAL_MS, () => setRevealed(true));
    return () => clock.cancelAfter(timer);
  }, [frozen, clock]);
  return revealed;
};

/**
 * The stage on the right: smoke, souls gathering into a black silhouette,
 * a flash, then the hero as they are dressed now, turning in 3D when it can.
 * Saves show the hero as chosen for them, never in an NSFW skin.
 */
export const RevealStage = ({
  story,
  active,
}: {
  story: RitualStory;
  active: boolean;
}) => {
  const frozen = useContext(RitualStatic);
  const revealed = useRevealed(frozen);
  const [modelReady, setModelReady] = useState(false);
  const winner = revealHero(story);
  const hero = story.heroesById.get(winner?.heroId ?? -1);
  if (!hero) return null;
  return (
    <RevealScene
      active={active}
      hero={hero}
      modelReady={modelReady}
      revealed={revealed}
      setModelReady={setModelReady}
      story={story}
    />
  );
};

const RevealScene = ({
  story,
  hero,
  active,
  revealed,
  modelReady,
  setModelReady,
}: {
  story: RitualStory;
  hero: DeadlockHero;
  active: boolean;
  revealed: boolean;
  modelReady: boolean;
  setModelReady: (ready: boolean) => void;
}) => {
  const frozen = useContext(RitualStatic);
  const tall = useContext(RitualFormatContext) === "tall";
  const { worn, show3d } = useHeroModel(story, hero, active);
  const showModel = revealed && modelReady;
  return (
    <div className='absolute inset-0'>
      {SMOKE.map((puff) => {
        const style: RitualVars = {
          "--o": String(puff.o),
          "--d": `${puff.d}ms`,
          background: `radial-gradient(45% 40% at ${puff.at}, oklch(0.75 0.02 240 / 0.45), transparent 70%)`,
        };
        return (
          <div
            className={cn(
              "ritual-smoke absolute inset-0 transition-opacity duration-1000",
              revealed && "!opacity-0",
            )}
            key={puff.at}
            style={style}
          />
        );
      })}
      <div className='ritual-deco absolute inset-0' style={SILHOUETTE_STYLE}>
        <HeroPortrait
          className={cn(
            "origin-bottom transition-[filter,opacity,transform] duration-700 ease-[cubic-bezier(0.16,1,0.3,1)]",
            revealed ? "brightness-100 scale-100" : "brightness-0 scale-[0.94]",
            showModel && "opacity-0",
          )}
          hero={hero}
          story={story}
        />
      </div>
      {show3d && (
        <ModelLayer visible={showModel}>
          <SkinModelPreview
            hero={hero.name}
            onReadyChange={setModelReady}
            skin={worn}
            stage
          />
        </ModelLayer>
      )}
      <div
        className={cn(
          "pointer-events-none absolute top-1/2",
          tall ? "left-1/2" : "left-[58%]",
        )}>
        {GATHERING.map((orb) => {
          const style: RitualVars = {
            "--from-x": `${orb.x}px`,
            "--from-y": `${orb.y}px`,
            "--d": `${orb.delay}ms`,
          };
          return (
            <span
              className='ritual-converge absolute size-2 rounded-full bg-[oklch(0.95_0.08_205)] shadow-[0_0_10px_3px_oklch(0.85_0.12_205/0.7)]'
              key={`${orb.x}:${orb.y}`}
              style={style}
            />
          );
        })}
      </div>
      {revealed && !frozen && (
        <div
          className={cn(
            "ritual-flash pointer-events-none absolute inset-0",
            tall
              ? "bg-[radial-gradient(60%_45%_at_50%_50%,oklch(0.95_0.06_85/0.9),transparent_70%)]"
              : "bg-[radial-gradient(50%_50%_at_58%_50%,oklch(0.95_0.06_85/0.9),transparent_70%)]",
          )}
        />
      )}
    </div>
  );
};

/** Shrines: the hero who won the player the most besides their main, revealed out of the smoke. */
export const PageReveal = ({ story }: { story: RitualStory }) => {
  const { t } = useTranslation();
  const winner = revealHero(story);
  const hero = winner && story.heroesById.get(winner.heroId);
  if (!winner || !hero) return null;
  return (
    <div className='flex flex-1 flex-col justify-end gap-5'>
      <Beat
        as='p'
        className='text-balance text-[17px] leading-snug'
        delay={200}
        role='support'>
        {t("ritual.reveal.kicker")}
      </Beat>
      <Beat className='origin-left' delay={REVEAL_MS} role='slam'>
        <h2 className='font-bold font-primary text-[84px] uppercase leading-[0.82]'>
          {hero.name}
        </h2>
      </Beat>
      <Beat
        as='p'
        className='text-[15px] text-[oklch(0.85_0.03_85/0.8)]'
        delay={REVEAL_MS + SLAM_IMPACT_MS}
        role='support'>
        {t("ritual.reveal.line", {
          count: winner.wins,
          rate: Math.round((winner.wins / winner.matches) * 100),
        })}
      </Beat>
    </div>
  );
};
