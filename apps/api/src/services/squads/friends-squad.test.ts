import { describe, expect, it } from "bun:test";
import type { SquadFriendRow, SquadProfileRow } from "@deadlock-mods/database";
import { arePlayingTogether, toFriendsSquad } from "./friends-squad";

const NOW = new Date("2026-12-03T12:00:00.000Z");
const ME = "76561190000000001";
const FRIEND = "76561190000000002";
const minutesAgo = (minutes: number) =>
  new Date(NOW.getTime() - minutes * 60 * 1000);

const profile = (fields: Partial<SquadProfileRow>): SquadProfileRow => ({
  userId: "user",
  displayName: null,
  mains: null,
  mainPriorities: null,
  sharesSkins: true,
  discoverable: false,
  searchable: false,
  loadout: null,
  loadoutRevision: 0,
  loadoutUpdatedAt: null,
  lastSeenAt: null,
  inGameAt: null,
  activity: null,
  coPlayers: null,
  coPlayersAt: null,
  ...fields,
});

const teammates = (steamId: string, at = minutesAgo(1)) =>
  profile({ coPlayers: [steamId], coPlayersAt: at });

describe("arePlayingTogether", () => {
  it("is true when both report the other as a teammate", () => {
    expect(
      arePlayingTogether(
        { steamId: ME, profile: teammates(FRIEND) },
        { steamId: FRIEND, profile: teammates(ME) },
        NOW,
      ),
    ).toBe(true);
  });

  it("is false when only the friend claims to play with the caller", () => {
    expect(
      arePlayingTogether(
        { steamId: ME, profile: profile({}) },
        { steamId: FRIEND, profile: teammates(ME) },
        NOW,
      ),
    ).toBe(false);
  });

  it("is false once a report is older than an in-game status", () => {
    expect(
      arePlayingTogether(
        { steamId: ME, profile: teammates(FRIEND) },
        { steamId: FRIEND, profile: teammates(ME, minutesAgo(10)) },
        NOW,
      ),
    ).toBe(false);
  });
});

describe("toFriendsSquad", () => {
  const loadout = {
    version: "1" as const,
    heroes: [
      {
        heroKey: "hero_haze",
        mods: [{ remoteId: "123", submissionType: "mod" as const }],
      },
    ],
  };
  const friend = (fields: Partial<SquadProfileRow>): SquadFriendRow => ({
    userId: "friend",
    steamId: FRIEND,
    name: "Friend",
    image: null,
    since: minutesAgo(60),
    profile: profile({
      loadout,
      loadoutRevision: 2,
      loadoutUpdatedAt: minutesAgo(5),
      ...fields,
    }),
  });
  const caller = {
    userId: "me",
    steamId: ME,
    name: "Me",
    profile: teammates(FRIEND),
  };

  it("lists the caller first, marks a friend who plays with them and counts friends without Steam", () => {
    const squad = toFriendsSquad(
      caller,
      [
        friend({ coPlayers: [ME], coPlayersAt: minutesAgo(1) }),
        { ...friend({}), userId: "no-steam", steamId: null },
      ],
      NOW,
    );
    expect(squad.members.map((member) => member.steamId)).toEqual([ME, FRIEND]);
    expect(squad.members[1]?.playingWithMe).toBe(true);
    expect(squad.members[1]?.loadout?.revision).toBe(2);
    expect(squad.friendsWithoutSteam).toBe(1);
  });

  it("hides the loadout of a friend who stopped sharing skins", () => {
    const squad = toFriendsSquad(caller, [friend({ sharesSkins: false })], NOW);
    expect(squad.members[1]?.loadout).toBeNull();
  });

  it("keeps priorities only for heroes that are mains", () => {
    const squad = toFriendsSquad(
      caller,
      [
        friend({
          mains: ["hero_haze"],
          mainPriorities: { hero_haze: "top", hero_wraith: "high" },
        }),
      ],
      NOW,
    );
    expect(squad.members[1]?.mainPriorities).toEqual({ hero_haze: "top" });
  });
});
