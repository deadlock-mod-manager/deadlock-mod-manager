import { describe, expect, it } from "bun:test";
import type { FriendsMeV3 } from "@deadlock-mods/shared";
import { withChoice } from "./account-choice";

const me = (changes: Partial<FriendsMeV3> = {}): FriendsMeV3 => ({
  userId: "user-1",
  steamId: null,
  discordId: null,
  discordUsername: null,
  searchable: false,
  displayName: null,
  sharesMods: false,
  ...changes,
});

describe("withChoice", () => {
  it("keeps a newer choice when another one's answer arrives late", () => {
    expect(
      withChoice(
        me({ sharesMods: true }),
        "searchable",
        me({ searchable: true, sharesMods: false }),
      ),
    ).toEqual(me({ searchable: true, sharesMods: true }));
  });

  it("ignores an answer for an account the user has left", () => {
    const answer = me({ sharesMods: true });
    const next = me({ userId: "user-2" });
    expect(withChoice(next, "sharesMods", answer)).toBe(next);
    expect(withChoice(undefined, "sharesMods", answer)).toBeUndefined();
  });
});
