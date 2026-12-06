import type { Squad } from "@deadlock-mods/shared";
import { toast } from "@deadlock-mods/ui/components/sonner";
import { create } from "zustand";
import { queryClient } from "@/lib/client";
import { activeSyncServerUrl } from "@/lib/squads/active-sync-server";
import {
  acceptProposal,
  proposalToastId,
  type SquadProposal,
} from "@/lib/squads/reception";
import { squadsKey } from "@/lib/squads/use-squads";
import { usePersistedStore } from "@/lib/store";

type OfferRef = Pick<
  SquadProposal,
  "profileId" | "key" | "memberId" | "heroKey" | "remoteId"
>;

const snoozeKey = ({ profileId, key }: OfferRef) => `${profileId}:${key}`;

/** Offers answered with Not now. Held for this app session only, so the next launch asks again. */
const useSnoozedOffers = create<{ keys: ReadonlySet<string> }>()(() => ({
  keys: new Set(),
}));

export const useIsOfferSnoozed = (offer: OfferRef): boolean =>
  useSnoozedOffers((state) => state.keys.has(snoozeKey(offer)));

export const snoozeOffer = (offer: OfferRef): void => {
  useSnoozedOffers.setState(({ keys }) => ({
    keys: new Set(keys).add(snoozeKey(offer)),
  }));
  toast.dismiss(proposalToastId(offer));
};

/** Sets the friend to Auto in every squad you share with them, and wears this skin now. */
export const alwaysWearFriendSkins = (proposal: SquadProposal): void => {
  const state = usePersistedStore.getState();
  const origin = activeSyncServerUrl(state);
  const squads =
    origin === null
      ? []
      : (queryClient.getQueryData<Squad[]>(squadsKey(origin)) ?? []);
  for (const squad of squads) {
    if (squad.members.some((member) => member.steamId === proposal.memberId)) {
      state.setMemberReception(squad.id, proposal.memberId, "auto");
    }
  }
  acceptProposal(proposal);
};
