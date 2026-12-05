import type { Squad } from "@deadlock-mods/shared";
import { usePersistedStore } from "@/lib/store";
import { acceptFriendInvitation } from "./squads-api";

type AcceptInvitationInput = {
  squadId: string;
  inviterIsFriend: boolean;
};

/**
 * Joins the squad. When the inviter is not in the user's Steam friends, the squad is
 * marked ask-only before the server adds the user, so a stranger's squad, later joiners
 * included, never installs skins unasked.
 */
export const acceptInvitation = async (
  serverOrigin: string,
  { squadId, inviterIsFriend }: AcceptInvitationInput,
): Promise<Squad> => {
  if (!inviterIsFriend) {
    usePersistedStore.getState().askBeforeReceiving(squadId);
  }
  return acceptFriendInvitation(serverOrigin, squadId);
};
