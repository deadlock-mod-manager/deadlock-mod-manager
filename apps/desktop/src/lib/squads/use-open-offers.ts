import { useMemo } from "react";
import type { HeroSelectableMod } from "@/lib/mods/hero-mods";
import { usePersistedStore } from "@/lib/store";
import { heroActiveSkins } from "./hero-active-skins";
import type { ProvenanceRecord } from "./provenance";
import { type SquadProposal, useSquadProposals } from "./proposals";

export type OpenOffer = SquadProposal & {
  /** The user's own skin on the hero that the friend's would replace; null when none is on or it does not replace one. */
  ownSkin: string | null;
};

/** The one rule for naming the skin an offer replaces: the hero's active skin in the library, other than the offered one. */
export const offerOwnSkin = (
  offer: Pick<SquadProposal, "heroKey" | "remoteId" | "replacesOwnSkin">,
  localMods: HeroSelectableMod[],
): string | null =>
  offer.replacesOwnSkin
    ? (heroActiveSkins(localMods)
        .get(offer.heroKey)
        ?.find((mod) => mod.remoteId !== offer.remoteId)?.name ?? null)
    : null;

const isPlaced = (
  offer: SquadProposal,
  records: readonly ProvenanceRecord[],
): boolean =>
  records.some(
    (record) =>
      record.profileId === offer.profileId &&
      record.heroKey === offer.heroKey &&
      record.placedRemoteId === offer.remoteId,
  );

/**
 * The latest cycle's offers in the active profile, for one member when
 * `memberId` is given, in the order they were offered. Each keeps its
 * `status`: `offered` waits for an answer, `snoozed` was put off for this
 * session, `accepted` goes on at the next chance. An offer already on its
 * hero is left out, even before the next cycle drops it.
 */
export const useOpenOffers = (memberId?: string): OpenOffer[] => {
  const proposals = useSquadProposals((state) => state.proposals);
  const profileId = usePersistedStore((state) => state.activeProfileId);
  const records = usePersistedStore((state) => state.friendSkinRecords);
  const localMods = usePersistedStore((state) => state.localMods);
  return useMemo(
    () =>
      [...proposals.values()]
        .filter(
          (offer) =>
            offer.listed &&
            offer.status !== "failed" &&
            offer.profileId === profileId &&
            (memberId === undefined || offer.memberId === memberId) &&
            !isPlaced(offer, records),
        )
        .map((offer) => ({
          ...offer,
          ownSkin: offerOwnSkin(offer, localMods),
        })),
    [proposals, profileId, records, localMods, memberId],
  );
};
