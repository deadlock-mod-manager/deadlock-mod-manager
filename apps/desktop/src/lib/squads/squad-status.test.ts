import { describe, expect, it } from "bun:test";
import type { Squad } from "@deadlock-mods/shared";
import type { SquadActivityEvent } from "./squad-activity";
import {
  type SquadStatusInput,
  squadHeadcount,
  squadStatusView,
} from "./squad-status";

const NOW = Date.parse("2026-01-01T12:00:00Z");
const SELF = "76561198000000001";
const ANA = "76561198000000002";
const BEN = "76561198000000003";

const seen = (minutesAgo: number) =>
  new Date(NOW - minutesAgo * 60_000).toISOString();

const squad = (
  id: string,
  members: [string, string | null | undefined, boolean?][],
): Squad => ({
  id,
  name: id,
  ownerSteamId: SELF,
  expiresAt: null,
  createdAt: seen(60),
  members: members.map(([steamId, lastSeenAt, inGame]) => ({
    steamId,
    sharesSkins: true,
    joinedAt: seen(60),
    loadout: null,
    lastSeenAt,
    inGame,
  })),
});

const input = (
  overrides: Partial<SquadStatusInput> = {},
): SquadStatusInput => ({
  serverUrl: "https://sync.example.com",
  signedIn: true,
  selfSteamId: SELF,
  displayName: "Yan",
  failed: false,
  syncing: false,
  squads: [squad("a", [[SELF, seen(0)]])],
  lastSyncAt: NOW - 5 * 60_000,
  friendSkinsOn: 0,
  lastEvent: null,
  now: NOW,
  ...overrides,
});

const event = (
  overrides: Partial<SquadActivityEvent> = {},
): SquadActivityEvent => ({
  id: 1,
  at: NOW - 2 * 60_000,
  kind: "placed",
  heroKey: "Haze",
  memberName: "Ana",
  reason: null,
  key: null,
  ...overrides,
});

const keys = (view: ReturnType<typeof squadStatusView>) =>
  view.lines.map((line) => line.key);

describe("squadStatusView", () => {
  it.each([
    ["not signed in", { signedIn: false }, "notSignedIn", "muted"],
    ["still checking", { signedIn: null }, "syncing", "busy"],
    ["idle", {}, "idle", "ok"],
    ["syncing", { syncing: true }, "syncing", "busy"],
    ["unreachable", { failed: true }, "error", "warning"],
    ["friend skins on", { friendSkinsOn: 2 }, "active", "accent"],
  ] as const)("%s", (_name, overrides, state, tone) => {
    const view = squadStatusView(input(overrides));
    expect(view.state).toBe(state);
    expect(view.tone).toBe(tone);
  });

  it("shows a warning icon only when the server is out of reach", () => {
    expect(squadStatusView(input({ failed: true })).icon).toBe("warning");
    expect(squadStatusView(input()).icon).toBe("users");
  });

  it("keeps a failure ahead of friend skins and a running sync", () => {
    expect(
      squadStatusView(input({ failed: true, syncing: true, friendSkinsOn: 3 }))
        .state,
    ).toBe("error");
  });

  it("lists only the server and the sign-in prompt when signed out", () => {
    expect(keys(squadStatusView(input({ signedIn: false })))).toEqual([
      "squadStatus.server",
      "squadStatus.notSignedIn",
    ]);
  });

  it("summarises a signed-in user", () => {
    const view = squadStatusView(
      input({
        squads: [
          squad("a", [
            [SELF, seen(0)],
            [ANA, seen(1)],
          ]),
        ],
        friendSkinsOn: 1,
        lastEvent: event(),
      }),
    );
    expect(view.lines).toEqual([
      { key: "squadStatus.server", params: { host: "sync.example.com" } },
      { key: "squadStatus.signedInAs", params: { name: "Yan" } },
      { key: "squadStatus.squads", params: { count: 1 } },
      { key: "squadStatus.onlineFriends", params: { count: 1 } },
      { key: "squadStatus.lastSync", params: { time: "5 minutes ago" } },
      { key: "squadStatus.friendSkinsOn", params: { count: 1 } },
    ]);
    expect(view.lastEvent).toEqual({
      key: "squadStatus.events.placed",
      params: { name: "Ana", hero: "Haze", time: "2 minutes ago" },
    });
  });

  it("adds the friends playing to the online line", () => {
    const view = squadStatusView(
      input({
        squads: [
          squad("a", [
            [SELF, seen(0), true],
            [ANA, seen(1), true],
            [BEN, seen(1)],
          ]),
        ],
      }),
    );
    expect(view.lines).toContainEqual({
      key: "squadStatus.onlineFriendsPlaying",
      params: { count: 2, playing: 1 },
    });
    expect(view.playingFriends.map((member) => member.steamId)).toEqual([ANA]);
  });

  it("drops the name when none was sent and the counts while the squads are unknown", () => {
    const view = squadStatusView(
      input({ displayName: null, squads: undefined, lastSyncAt: null }),
    );
    expect(keys(view)).toEqual([
      "squadStatus.server",
      "squadStatus.signedIn",
      "squadStatus.neverSynced",
      "squadStatus.noFriendSkins",
    ]);
  });

  it("names the reason a friend skin was left off", () => {
    const view = squadStatusView(
      input({ lastEvent: event({ kind: "skipped", reason: "nsfw-blocked" }) }),
    );
    expect(view.lastEvent?.key).toBe("squadStatus.events.skipped.nsfw-blocked");
  });

  it("falls back to the raw text when the server address cannot be parsed", () => {
    expect(
      squadStatusView(input({ serverUrl: "not a url" })).lines[0]?.params,
    ).toEqual({ host: "not a url" });
  });
});

describe("squadHeadcount", () => {
  it("counts a friend once across squads and leaves out the user and absent friends", () => {
    const squads = [
      squad("a", [
        [SELF, seen(0)],
        [ANA, seen(1)],
        [BEN, seen(30)],
      ]),
      squad("b", [
        [SELF, seen(0)],
        [ANA, seen(1)],
      ]),
    ];
    expect(squadHeadcount(squads, SELF, NOW)).toEqual({
      squads: 2,
      onlineFriends: 1,
      playingFriends: [],
    });
  });

  it("counts a playing friend as online and as playing, not the user or a stale flag", () => {
    const squads = [
      squad("a", [
        [SELF, seen(0), true],
        [ANA, seen(1), true],
        [BEN, seen(30), true],
      ]),
    ];
    const headcount = squadHeadcount(squads, SELF, NOW);
    expect(headcount.onlineFriends).toBe(1);
    expect(headcount.playingFriends.map((member) => member.steamId)).toEqual([
      ANA,
    ]);
  });

  it("counts nobody online when the server does not report presence", () => {
    expect(squadHeadcount([squad("a", [[ANA, undefined]])], SELF, NOW)).toEqual(
      { squads: 1, onlineFriends: 0, playingFriends: [] },
    );
  });
});
