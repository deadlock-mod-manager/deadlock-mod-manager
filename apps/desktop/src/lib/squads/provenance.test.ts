import { describe, expect, it } from "bun:test";
import { createProfileId } from "@/types/profiles";
import { hasSquadWork, type ProvenanceRecord } from "./provenance";

const record: ProvenanceRecord = {
  profileId: createProfileId("profile-a"),
  heroKey: "haze",
  memberId: "alice",
  placedRemoteId: "1",
  displacedRemoteIds: [],
  swapPending: false,
};

describe("hasSquadWork", () => {
  it("is false with no server and no friend skin records", () => {
    expect(hasSquadWork(null, [])).toBe(false);
  });

  it("is true with a server, so the startup clear and reception still run", () => {
    expect(hasSquadWork("https://sync.example.com", [])).toBe(true);
  });

  it("is true with only records, so a leftover friend skin is restored", () => {
    expect(hasSquadWork(null, [record])).toBe(true);
  });
});
