import {
  type Loadout,
  type LoadoutMod,
  normalizeHero,
} from "@deadlock-mods/shared";

export type LoadoutSkin = {
  /** As published in the loadout. */
  heroKey: string;
  /** The hero's canonical name, else `heroKey`. */
  hero: string;
  mod: LoadoutMod;
};

/** Every non-sound mod of a loadout, hero by hero. */
export const loadoutSkins = (loadout: Loadout | undefined): LoadoutSkin[] =>
  (loadout?.heroes ?? []).flatMap(({ heroKey, mods }) => {
    const hero = normalizeHero(heroKey) ?? heroKey;
    return mods
      .filter((mod) => mod.submissionType !== "sound")
      .map((mod) => ({ heroKey, hero, mod }));
  });
