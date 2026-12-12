import { type Query, useIsFetching, useQuery } from "@tanstack/react-query";
import { useContext, useEffect, useState } from "react";
import { useActiveProfileFolder } from "@/hooks/use-mod-health";
import { useLaunchProgress } from "@/lib/launch-progress";
import { skinRenderOptions } from "@/lib/mod-thumbnails";
import type { HeroLook } from "@/lib/ritual/ritual";
import {
  lookRenderSkin,
  type RitualStory,
  shownLooks,
} from "@/lib/ritual/story";
import { usePersistedStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { LocalMod } from "@/types/mods";
import { RitualStatic } from "./ritual-motion";

const isHeroDecode = ({ queryKey: [scope] }: Query) =>
  scope === "skin-model-preview" || scope === "mod-preview-info";

/** The backend decodes one model at a time; a render waits while a live 3D hero decodes, and while the game launches. */
export const useRendersPaused = () => {
  const launching = useLaunchProgress((state) => state.inFlight !== null);
  return useIsFetching({ predicate: isHeroDecode }) > 0 || launching;
};

const useLookRender = (look: HeroLook<LocalMod>) => {
  const enabled3d = usePersistedStore((state) => state.foundry3dPreviewEnabled);
  const profileFolder = useActiveProfileFolder();
  const paused = useRendersPaused();
  return useQuery({
    ...skinRenderOptions(lookRenderSkin(look, enabled3d), profileFolder),
    enabled: !paused,
  });
};

/**
 * Our own render of the worn skin, laid over the hero card once it is ready.
 * It brings its own ground so the card never shows through: one hero per mirror.
 */
export const LookRender = ({ look }: { look: HeroLook<LocalMod> }) => {
  const frozen = useContext(RitualStatic);
  const { data, isFetchedAfterMount } = useLookRender(look);
  if (!data) return null;
  return (
    <div
      className={cn(
        "absolute inset-0 bg-[radial-gradient(ellipse_at_50%_75%,oklch(0.32_0.05_250),oklch(0.13_0.03_250))] overflow-hidden",
        !frozen &&
          isFetchedAfterMount &&
          "motion-safe:fade-in motion-safe:animate-in motion-safe:duration-700",
      )}>
      <img
        alt=''
        // Waist up, like the hero cards in the mirrors beside it.
        className='absolute top-[7%] left-1/2 h-[180%] w-auto max-w-none -translate-x-1/2'
        src={data}
      />
    </div>
  );
};

const LookRenderWarmup = ({ look }: { look: HeroLook<LocalMod> }) => {
  useLookRender(look);
  return null;
};

/**
 * Renders the dressing room's skins from the moment the story opens, one at a
 * time, and keeps them for its whole length and for exports.
 */
export const LookRenderWarmups = ({ story }: { story: RitualStory }) => {
  // Mounts after the hero warmups beside it, so the decode gate already sees their fetches.
  const [started, setStarted] = useState(false);
  useEffect(() => setStarted(true), []);
  if (!started) return null;
  return shownLooks(story).map((look) => (
    <LookRenderWarmup key={look.hero} look={look} />
  ));
};
