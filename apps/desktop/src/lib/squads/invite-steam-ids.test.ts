import { describe, expect, it } from "bun:test";
import { inviteSteamIds } from "./invite-steam-ids";

const TICKED = "76561198000000002";
const PASTED = "76561198000000003";
const MEMBER = "76561198000000004";

describe("inviteSteamIds", () => {
  it("sends a pasted ID the user did not add along with the ticked friends", () => {
    expect(inviteSteamIds(new Set([TICKED]), PASTED, new Set())).toEqual([
      TICKED,
      PASTED,
    ]);
  });

  it.each([
    ["nothing valid is pasted", null],
    ["the pasted ID is already ticked", TICKED],
    ["the pasted ID is already in the squad", MEMBER],
  ])("sends only the ticked friends when %s", (_case, pastedId) => {
    expect(
      inviteSteamIds(new Set([TICKED]), pastedId, new Set([MEMBER])),
    ).toEqual([TICKED]);
  });
});
