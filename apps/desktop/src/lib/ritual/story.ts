import type { DeadlockHero } from "@/lib/deadlock-api";
import type { RankAsset } from "@/lib/stats/api";
import type { LocalMod } from "@/types/mods";
import type {
  HeroLook,
  RitualArsenal,
  RitualMatches,
  RitualMoments,
} from "./ritual";

/** Everything the story's pages show. */
export interface RitualStory {
  ritual: RitualMatches;
  moments: RitualMoments;
  rankAssets: RankAsset[];
  arsenal: RitualArsenal<LocalMod>;
  period: string;
  heroesById: Map<number, DeadlockHero>;
  /** Whose year this is, to find them in a match's details. */
  accountId: number | null;
}

/** The hero played the most. */
export const mainHero = (ritual: RitualMatches) =>
  [...ritual.heroes].sort((a, b) => b.matches - a.matches)[0];

/** The looks the dressing-room page has mirrors for. */
export const shownLooks = (story: RitualStory) =>
  story.arsenal.looks.slice(0, 4);

/** The skin a mirror may render in 3D: never an NSFW one, never with 3D off. */
export const lookRenderSkin = <T extends Pick<LocalMod, "isNSFW">>(
  look: HeroLook<T>,
  enabled3d: boolean,
): T | null => (enabled3d && look.worn && !look.worn.isNSFW ? look.worn : null);

/** How the hero stands on their pages: the card portrait, or a 3D render in the skin they wear or the game's own. */
export type RitualHeroLook = "portrait" | "worn" | "default";

/**
 * The skin to render the hero in: `null` for the game's own model, which also
 * stands in for a missing or NSFW skin; `undefined` keeps the card portrait.
 */
export const heroRenderSkin = <T extends Pick<LocalMod, "isNSFW">>(
  choice: RitualHeroLook,
  worn: T | null,
): T | null | undefined => {
  if (choice === "portrait") return undefined;
  return choice === "worn" && worn && !worn.isNSFW ? worn : null;
};

/**
 * The year's results as at most `max` notches, each a run of matches won when
 * most of them were: past a few hundred, notches would only overlap on the rim.
 */
export const rimNotches = (results: boolean[], max: number): boolean[] => {
  if (results.length <= max) return results;
  return Array.from({ length: max }, (_, notch) => {
    const run = results.slice(
      Math.floor((notch * results.length) / max),
      Math.floor(((notch + 1) * results.length) / max),
    );
    return run.filter(Boolean).length * 2 > run.length;
  });
};

/** How long a page stays before the story turns it on its own. */
export const PAGE_MS = 6500;

/** The hero's hero-select art: large, so it stays sharp at any size. */
export const heroBackdrop = (hero: DeadlockHero | undefined) =>
  hero?.images.background_image_webp ?? hero?.images.background_image;

/** The hero's card portrait. It is 280x380, so it is never drawn larger. */
export const heroPortrait = (hero: DeadlockHero | undefined) =>
  hero?.images.icon_hero_card_webp ?? hero?.images.icon_hero_card;

/** The page a step lands on; the story never wraps around. */
export const turnPage = (index: number, count: number, step: number): number =>
  Math.min(count - 1, Math.max(0, index + step));
