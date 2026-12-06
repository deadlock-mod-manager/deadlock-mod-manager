import type { TFunction } from "i18next";
import type { OpenOffer } from "@/lib/squads/use-open-offers";

const BODY_KEYS = {
  banner: {
    fresh: "squads.offer.goesOn",
    replacesNamed: "squads.offer.banner.replacesNamed",
    replaces: "squads.offer.banner.replaces",
  },
  toast: {
    fresh: "squads.offer.goesOn",
    replacesNamed: "squads.offer.toast.replacesNamed",
    replaces: "squads.offer.toast.replaces",
  },
} as const;

/** What an offer does to the hero: goes on it, replaces the user's named skin, or replaces an unnamed one. */
export const offerBody = (
  t: TFunction,
  offer: OpenOffer,
  style: keyof typeof BODY_KEYS,
): string => {
  const keys = BODY_KEYS[style];
  const params = {
    name: offer.memberName,
    hero: offer.heroKey,
    mod: offer.modName,
    skin: offer.ownSkin,
  };
  if (!offer.replacesOwnSkin) return t(keys.fresh, params);
  return t(offer.ownSkin ? keys.replacesNamed : keys.replaces, params);
};
