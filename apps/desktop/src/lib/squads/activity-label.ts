import { type GameActivity, normalizeHero } from "@deadlock-mods/shared";

export type ActivityLabel = {
  /** i18n key, interpolated with `hero`. */
  key: string;
  /** Display name, null when there is no hero or the app does not know it. */
  hero: string | null;
};

/** What a playing member is doing; without an activity they are only known to be in game. */
export const activityLabel = (
  activity: GameActivity | null | undefined,
): ActivityLabel => {
  if (!activity) return { key: "squads.member.playing", hero: null };
  if (activity.phase !== "match") {
    return { key: `squads.activity.${activity.phase}`, hero: null };
  }
  const hero = normalizeHero(activity.heroKey);
  return hero
    ? { key: "squads.activity.matchAs", hero }
    : { key: "squads.activity.match", hero: null };
};
