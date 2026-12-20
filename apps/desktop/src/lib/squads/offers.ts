import { loadoutSkins } from "./loadout-skins";
import type { Offer, SquadMemberState } from "./reconcile.types";

/** Every skin the members publish, member by member in join order, then hero by hero. */
export const squadOffers = (members: readonly SquadMemberState[]): Offer[] =>
  members.flatMap((member) =>
    loadoutSkins(member.published?.loadout).map(({ heroKey, mod }) => ({
      member,
      heroKey,
      mod,
    })),
  );
