import type { ProfileId } from "@/types/profiles";
import type { ProvenanceRecord } from "./provenance";
import type { SquadProposal } from "./reception";

type MemberReceptionInput = {
  profileId: ProfileId;
  memberId: string;
  records: readonly ProvenanceRecord[];
  proposals: readonly SquadProposal[];
};

/** A proposal already on the hero is shown as placed, not as offered, even before the next cycle drops it. */
export const memberReception = ({
  profileId,
  memberId,
  records,
  proposals,
}: MemberReceptionInput) => {
  const placed = records.filter(
    (record) => record.profileId === profileId && record.memberId === memberId,
  );
  const offered = proposals.filter(
    (proposal) =>
      proposal.profileId === profileId &&
      proposal.memberId === memberId &&
      !placed.some(
        (record) =>
          record.heroKey === proposal.heroKey &&
          record.placedRemoteId === proposal.remoteId,
      ),
  );
  return { placed, offered };
};
