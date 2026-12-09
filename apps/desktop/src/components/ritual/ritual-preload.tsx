import { useEffect, useMemo, useRef } from "react";
import { useMatchDetails } from "@/hooks/use-player-stats";
import type { RitualStory } from "@/lib/ritual/story";
import { storyImages } from "./ritual-story-pages";

/**
 * Fetches and decodes the story's images and match details when it opens, and
 * holds them for its whole length, so no page waits on the network as it turns.
 */
export const RitualPreload = ({ story }: { story: RitualStory }) => {
  const images = useMemo(() => storyImages(story), [story]);
  const held = useRef<HTMLImageElement[]>([]);
  useEffect(() => {
    held.current = images.map((src) => {
      const image = new Image();
      image.src = src;
      void image.decode().catch(() => undefined);
      return image;
    });
  }, [images]);
  useMatchDetails(
    story.ritual.biggestPush?.match.match_id ?? null,
    story.accountId,
  );
  useMatchDetails(story.moments.mostKills?.match_id ?? null, story.accountId);
  return null;
};
