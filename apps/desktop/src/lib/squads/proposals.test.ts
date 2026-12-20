import { beforeEach, describe, expect, it, mock } from "bun:test";
import type { State } from "@/lib/store";
import { createProfileId } from "@/types/profiles";
import type { ProposalDraft } from "./proposals";
import { dismissedKey } from "./reconcile";

const keepSquadDownload = mock((_remoteId: string) => undefined);
const dismissed: string[] = [];
const storeState: Pick<
  State,
  | "dismissFriendSkin"
  | "keepSquadDownload"
  | "keepOwnSkinHeroes"
  | "setKeepOwnSkin"
  | "dropFriendSkinRecord"
> = {
  dismissFriendSkin: (key) => {
    dismissed.push(key);
  },
  keepSquadDownload,
  keepOwnSkinHeroes: [],
  setKeepOwnSkin: (heroKey, keep) => {
    storeState.keepOwnSkinHeroes = keep ? [heroKey] : [];
  },
  dropFriendSkinRecord: () => undefined,
};
const dismissedToasts: string[] = [];

mock.module("@/lib/store", () => ({
  usePersistedStore: { getState: () => storeState },
}));
mock.module("@deadlock-mods/ui/components/sonner", () => ({
  toast: {
    dismiss: (id: string) => {
      dismissedToasts.push(id);
    },
    custom: () => undefined,
  },
}));

const {
  acceptProposal,
  acceptedProposals,
  clearFailures,
  failedSkinKeys,
  failProposal,
  ignoreProposal,
  keepOwnSkin,
  listProposals,
  settleKeptHeroProposals,
  settleProposal,
  settleWithdrawnProposals,
  useSquadProposals,
} = await import("./proposals");
const { setReceptionCycle } = await import("./reception");

const A = createProfileId("profile-a");
const B = createProfileId("profile-b");

const draft = (
  memberId: string,
  remoteId: string,
  replacesOwnSkin = false,
  profileId = A,
): ProposalDraft => ({
  profileId,
  memberId,
  memberName: memberId,
  heroKey: "haze",
  remoteId,
  modName: remoteId,
  replacesOwnSkin,
});

const announced = (...drafts: ProposalDraft[]) =>
  listProposals(drafts).map((proposal) => proposal.remoteId);

const proposalOf = (entry: ProposalDraft) => {
  const proposal = useSquadProposals
    .getState()
    .proposals.get(
      `${entry.profileId}:${entry.memberId}:haze:${entry.remoteId}`,
    );
  if (!proposal) throw new Error(`No proposal for ${entry.remoteId}`);
  return proposal;
};

const isAccepted = (entry: ProposalDraft) =>
  acceptedProposals(entry.profileId).has(
    `${entry.profileId}:${entry.memberId}:haze:${entry.remoteId}`,
  );

const offerAndAccept = (entry: ProposalDraft) => {
  listProposals([entry]);
  acceptProposal(proposalOf(entry));
};

describe("squad offers", () => {
  beforeEach(() => {
    setReceptionCycle(null);
    useSquadProposals.setState({ proposals: new Map() });
    storeState.keepOwnSkinHeroes = [];
    dismissed.length = 0;
    dismissedToasts.length = 0;
    keepSquadDownload.mockClear();
  });

  it("announces an offer once, and again when the pick or the question changes", () => {
    expect(announced(draft("alice", "h1"))).toEqual(["h1"]);
    expect(announced(draft("alice", "h1"))).toEqual([]);
    expect(announced(draft("alice", "h2"))).toEqual(["h2"]);
    expect(announced(draft("alice", "h1"))).toEqual(["h1"]);
    expect(announced(draft("alice", "h1", true))).toEqual(["h1"]);
    expect(announced(draft("alice", "h1", true), draft("bob", "h1"))).toEqual([
      "h1",
    ]);
  });

  it("keeps an answer until the skin is refused, then asks again if it is offered again", () => {
    const offer = draft("carol", "h1");
    offerAndAccept(offer);

    expect(announced(offer)).toEqual([]);
    expect(isAccepted(offer)).toBe(true);
    expect(keepSquadDownload).toHaveBeenCalledWith("h1");

    settleProposal(offer);

    expect(isAccepted(offer)).toBe(false);
    expect(announced(offer)).toEqual(["h1"]);
  });

  it("asks again about an ignored skin offered later, and keeps it dismissed", () => {
    const offer = draft("dave", "h1");
    listProposals([offer]);
    ignoreProposal(proposalOf(offer));

    expect(dismissed).toEqual([dismissedKey("dave", "haze", "h1")]);
    expect(announced(offer)).toEqual(["h1"]);
  });

  it("drops the answer to a pick the friend replaced", () => {
    const first = draft("erin", "h1");
    offerAndAccept(first);
    listProposals([draft("erin", "h2")]);

    expect(isAccepted(first)).toBe(false);
    expect(announced(first)).toEqual(["h1"]);
  });

  it("keeps an answer while the offer is unlisted, as through a profile switch and back", () => {
    const offer = draft("finn", "h1");
    offerAndAccept(offer);

    listProposals([draft("finn", "h1", false, B)]);

    expect(isAccepted(offer)).toBe(true);
    expect(announced(offer)).toEqual([]);
  });

  it("voids answers in every profile once the friend stops listing the skin, so listing it again asks again", () => {
    const offer = draft("frank", "h1");
    const otherProfile = draft("frank", "h1", false, B);
    offerAndAccept(otherProfile);
    offerAndAccept(offer);

    settleWithdrawnProposals(new Set(["frank"]), () => false);

    expect(isAccepted(offer)).toBe(false);
    expect(isAccepted(otherProfile)).toBe(false);
    expect(announced(offer)).toEqual(["h1"]);
  });

  it("keeps the answer while the friend still lists the skin, even unpublished for a while", () => {
    const offer = draft("gina", "h1");
    offerAndAccept(offer);

    settleWithdrawnProposals(new Set(["gina"]), () => true);
    settleWithdrawnProposals(new Set(), () => false);

    expect(isAccepted(offer)).toBe(true);
  });

  describe("keeping the user's own skin on a hero", () => {
    it("closes the question and voids its answer, so letting friends' skins back asks again", () => {
      const offer = draft("jade", "h1");
      offerAndAccept(offer);
      listProposals([offer, draft("kim", "h2")]);

      keepOwnSkin("haze");

      expect(storeState.keepOwnSkinHeroes).toEqual(["haze"]);
      expect(isAccepted(offer)).toBe(false);
      expect(dismissedToasts).toContain(`${A}:jade:haze:h1`);
      expect(useSquadProposals.getState().proposals.size).toBe(0);
      expect(announced(offer)).toEqual(["h1"]);
    });

    it("voids an answer the planner can no longer see once the hero is kept", () => {
      const offer = draft("lou", "h1");
      offerAndAccept(offer);

      settleKeptHeroProposals(new Set(["haze"]));

      expect(isAccepted(offer)).toBe(false);
    });

    it("ignores Wear it from a toast left open for a kept hero", () => {
      const offer = draft("max", "h1");
      listProposals([offer]);
      storeState.keepOwnSkinHeroes = ["haze"];

      acceptProposal(proposalOf(offer));

      expect(isAccepted(offer)).toBe(false);
      expect(keepSquadDownload).not.toHaveBeenCalled();
    });
  });

  it("keeps a failure through settling, counts it in every profile, and retries once cleared", () => {
    const offer = draft("nora", "h1");
    failProposal(offer);

    settleProposal(offer);
    settleWithdrawnProposals(new Set(["nora"]), () => false);
    expect(failedSkinKeys()).toEqual([dismissedKey("nora", "haze", "h1")]);

    clearFailures((failed) => failed.remoteId === "h1");
    expect(failedSkinKeys()).toEqual([]);
  });
});
