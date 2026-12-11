import { type QueryClient, useQuery } from "@tanstack/react-query";
import { type ReactNode, useContext } from "react";
import { useActiveProfileFolder } from "@/hooks/use-mod-health";
import type { DeadlockHero } from "@/lib/deadlock-api";
import {
  defaultHeroRenderOptions,
  skinRenderOptions,
} from "@/lib/mod-thumbnails";
import {
  heroPortrait,
  heroRenderSkin,
  lookRenderSkin,
  type RitualHeroLook,
  type RitualStory,
  shownLooks,
} from "@/lib/ritual/story";
import { SkinModelWarmup } from "@/components/wardrobe/skin-look-preview";
import { useLaunchProgress } from "@/lib/launch-progress";
import { usePersistedStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { LookRenderWarmups, useRendersPaused } from "./look-render";
import {
  RitualClockContext,
  RitualFormatContext,
  RitualHeroLookContext,
  RitualStatic,
} from "./ritual-motion";

const wornSkin = (story: RitualStory, hero: DeadlockHero) =>
  story.arsenal.looks.find((look) => look.hero === hero.name)?.worn ?? null;

/** The hero rendered in 3D as chosen for saving, or null while it renders or when the portrait was chosen. */
const useHeroRender = (
  story: RitualStory,
  hero: DeadlockHero,
  choice: RitualHeroLook | null,
) => {
  const profileFolder = useActiveProfileFolder();
  const paused = useRendersPaused();
  const skin =
    choice === null ? undefined : heroRenderSkin(choice, wornSkin(story, hero));
  const worn = useQuery({
    ...skinRenderOptions(skin ?? null, profileFolder),
    enabled: !paused,
  });
  const base = useQuery({
    ...defaultHeroRenderOptions(hero.name),
    enabled: skin === null && !paused,
  });
  if (skin === undefined) return null;
  return (skin ? worn.data : base.data) ?? null;
};

/**
 * Renders the story's heroes as chosen, and the dressing room's mirrors,
 * before a save pictures them; one that fails keeps its card.
 */
export const prepareHeroRenders = (
  client: QueryClient,
  story: RitualStory,
  heroes: DeadlockHero[],
  choice: RitualHeroLook,
  enabled3d: boolean,
  profileFolder: string | null,
) => {
  // During a launch the save keeps the card fallbacks, as `useRendersPaused` does on screen.
  if (useLaunchProgress.getState().inFlight !== null)
    return Promise.resolve([]);
  return Promise.all([
    ...heroes.map((hero) => {
      const skin = heroRenderSkin(choice, wornSkin(story, hero));
      if (skin === undefined) return null;
      const render = skin
        ? client.ensureQueryData(skinRenderOptions(skin, profileFolder))
        : client.ensureQueryData(defaultHeroRenderOptions(hero.name));
      return render.catch(() => null);
    }),
    ...shownLooks(story).map((look) => {
      const skin = lookRenderSkin(look, enabled3d);
      return (
        skin &&
        client
          .ensureQueryData(skinRenderOptions(skin, profileFolder))
          .catch(() => null)
      );
    }),
  ]);
};

/** The model only turns on its own, so clicks reach the story and turn the page. */
export const ModelLayer = ({
  visible,
  children,
}: {
  visible: boolean;
  children: ReactNode;
}) => (
  <div
    className={cn(
      "pointer-events-none absolute inset-0 transition-opacity duration-700",
      visible ? "opacity-100" : "opacity-0",
    )}>
    {children}
  </div>
);

/** The card portrait, or the hero's 3D render when one was chosen, at the card's size and anchored to the bottom of the art. */
export const HeroPortrait = ({
  story,
  hero,
  className,
}: {
  story: RitualStory;
  hero: DeadlockHero;
  className?: string;
}) => {
  const tall = useContext(RitualFormatContext) === "tall";
  const render = useHeroRender(story, hero, useContext(RitualHeroLookContext));
  const portrait = render ?? heroPortrait(hero);
  if (!portrait) return null;
  return (
    <img
      alt=''
      className={cn(
        "absolute right-[10%] bottom-0 h-[380px] w-[280px] object-contain object-bottom",
        // Above the cut on a phone page: centred, fading out before the card's edge.
        tall && "right-auto left-[calc(50%-140px)]",
        tall &&
          !render &&
          "[mask-image:linear-gradient(to_bottom,black_65%,transparent)]",
        className,
      )}
      src={portrait}
    />
  );
};

/**
 * Whether the hero turns live in 3D on this page, and in which skin: not in
 * exports or on a phone page, which show the chosen still render, and on the
 * in-app stage never in an NSFW skin.
 */
export const useHeroModel = (
  story: RitualStory,
  hero: DeadlockHero,
  active: boolean,
) => {
  const frozen = useContext(RitualStatic);
  // A filmed page is pictured frame by frame, which a live 3D model can't follow.
  const { filming } = useContext(RitualClockContext);
  const tall = useContext(RitualFormatContext) === "tall";
  const enabled3d = usePersistedStore((state) => state.foundry3dPreviewEnabled);
  const choice = useContext(RitualHeroLookContext);
  const skin = heroRenderSkin(choice ?? "worn", wornSkin(story, hero));
  return {
    worn: skin ?? null,
    show3d:
      skin !== undefined && active && !frozen && !filming && !tall && enabled3d,
  };
};

const HeroWarmup = ({
  story,
  hero,
  look,
}: {
  story: RitualStory;
  hero: DeadlockHero;
  look: RitualHeroLook;
}) => {
  const { worn, show3d } = useHeroModel(story, hero, true);
  useHeroRender(story, hero, look);
  return show3d ? <SkinModelWarmup hero={hero.name} skin={worn} /> : null;
};

/**
 * Decodes the story's 3D heroes and renders its mirrors from the moment it
 * opens, and keeps them for its whole length: a model takes seconds to decode,
 * longer than a page waits.
 */
export const RitualWarmup = ({
  story,
  heroes,
  look,
}: {
  story: RitualStory;
  heroes: DeadlockHero[];
  /** The look chosen for saving, rendered ahead of a save. */
  look: RitualHeroLook;
}) => (
  <>
    {heroes.map((hero) => (
      <HeroWarmup hero={hero} key={hero.id} look={look} story={story} />
    ))}
    <LookRenderWarmups story={story} />
  </>
);
