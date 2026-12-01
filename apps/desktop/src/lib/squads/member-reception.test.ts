import { describe, expect, it } from "bun:test";
import { createProfileId } from "@/types/profiles";
import { memberReception } from "./member-reception";
import type { ProvenanceRecord } from "./provenance";
import type { SquadProposal } from "./reception";

const profileId = createProfileId("default");

const proposal = (remoteId: string): SquadProposal => ({
  key: `propose:alice:haze:${remoteId}:1`,
  profileId,
  memberId: "alice",
  memberName: "Alice",
  heroKey: "haze",
  remoteId,
  modName: remoteId,
  replacesOwnSkin: false,
});

const placed: ProvenanceRecord = {
  profileId,
  heroKey: "haze",
  memberId: "alice",
  placedRemoteId: "h1",
  displacedRemoteIds: [],
  swapPending: false,
};

describe("memberReception", () => {
  it("stops offering a proposal once its skin is on the hero", () => {
    const rows = memberReception({
      profileId,
      memberId: "alice",
      records: [placed],
      proposals: [proposal("h1")],
    });

    expect(rows.placed).toEqual([placed]);
    expect(rows.offered).toEqual([]);
  });

  it("keeps offering another skin for the same hero", () => {
    const rows = memberReception({
      profileId,
      memberId: "alice",
      records: [placed],
      proposals: [proposal("h2")],
    });

    expect(rows.offered).toEqual([proposal("h2")]);
  });
});
