import { describe, expect, it } from "bun:test";
import type { Squad, SquadMember } from "@deadlock-mods/shared";
import { countOnlineFriends } from "./online-friends";

const NOW = Date.parse("2026-01-01T12:00:00Z");
const SELF = "76561198000000001";
const RECENT = "2026-01-01T11:59:00Z";
const OLD = "2026-01-01T10:00:00Z";

const member = (
  steamId: string,
  lastSeenAt: string | null | undefined,
  inGame?: boolean | null,
): SquadMember => ({
  steamId,
  sharesSkins: true,
  joinedAt: OLD,
  loadout: null,
  lastSeenAt,
  inGame,
});

const squad = (id: string, members: SquadMember[]): Squad => ({
  id,
  name: id,
  ownerSteamId: SELF,
  expiresAt: null,
  createdAt: OLD,
  members,
});

describe("countOnlineFriends", () => {
  it("counts each friend once across squads and leaves out the user", () => {
    const squads = [
      squad("a", [
        member(SELF, RECENT),
        member("76561198000000002", RECENT),
        member("76561198000000003", OLD),
      ]),
      squad("b", [member(SELF, RECENT), member("76561198000000002", RECENT)]),
    ];

    expect(countOnlineFriends(squads, SELF, NOW)).toEqual({
      online: 1,
      playing: 0,
      total: 2,
      playingMembers: [],
    });
  });

  it("counts a playing friend as online too, and ignores a stale or hidden in-game flag", () => {
    const playingFriend = member("76561198000000002", RECENT, true);
    const squads = [
      squad("a", [
        playingFriend,
        member("76561198000000003", RECENT, null),
        member("76561198000000004", RECENT, false),
        member("76561198000000005", OLD, true),
      ]),
    ];

    expect(countOnlineFriends(squads, SELF, NOW)).toEqual({
      online: 3,
      playing: 1,
      total: 4,
      playingMembers: [playingFriend],
    });
  });

  it("has no count without friends or presence from the server", () => {
    expect(
      countOnlineFriends([squad("a", [member(SELF, RECENT)])], SELF, NOW),
    ).toBeNull();
    expect(
      countOnlineFriends(
        [squad("a", [member(SELF, undefined), member("2", undefined)])],
        SELF,
        NOW,
      ),
    ).toBeNull();
  });
});
