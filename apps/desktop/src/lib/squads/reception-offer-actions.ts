import type { Squad } from "@deadlock-mods/shared";
import { queryClient } from "@/lib/client";
import { activeSyncServerUrl } from "@/lib/squads/active-sync-server";
import { acceptProposal, type SquadProposal } from "@/lib/squads/proposals";
import { squadsKey } from "@/lib/squads/use-squads";
import { usePersistedStore } from "@/lib/store";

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
