import { describe, expect, it } from "bun:test";
import type { Squad, SquadPick } from "@deadlock-mods/shared";
import { pickUsesToSend, type SentPickUses } from "./pick-uses";

const SELF = "76561198000000001";
const FRIEND = "76561198000000002";
const FETCHED_AT = 1000;

const pick = (remoteId: string, usedBy?: string[]): SquadPick => ({
  remoteId,
  note: null,
  addedBy: FRIEND,
  addedAt: "2026-11-29T00:00:00.000Z",
  usedBy,
});

const squad = (
  id: string,
  picks: SquadPick[] | undefined,
  sharesSkins = true,
): Squad => ({
  id,
  name: id,
  ownerSteamId: FRIEND,
  expiresAt: null,
  createdAt: "2026-11-29T00:00:00.000Z",
  members: [FRIEND, SELF].map((steamId) => ({
    steamId,
    sharesSkins: steamId === SELF ? sharesSkins : true,
    joinedAt: "2026-11-29T00:00:00.000Z",
    loadout: null,
  })),
  picks,
});

const send = (
  squads: Squad[],
  {
    enabled = ["1", "snd-2", "local-x", "99"],
    shareSkins = true,
    sent = new Map<string, SentPickUses>(),
  }: {
    enabled?: string[];
    shareSkins?: boolean;
    sent?: Map<string, SentPickUses>;
  } = {},
) =>
  pickUsesToSend({
    squads,
    selfSteamId: SELF,
    shareSkins,
    enabledRemoteIds: new Set(enabled),
    sent,
    fetchedAt: FETCHED_AT,
  });

const sentAt = (squadId: string, remoteIds: string[], at: number) =>
  new Map([[squadId, { remoteIds, at }]]);

describe("pickUsesToSend", () => {
  it("reports only the squad's picks that are enabled, never other library mods", () => {
    expect(
      send([squad("a", [pick("1", []), pick("snd-2", []), pick("3", [])])]),
    ).toEqual([{ squadId: "a", enabledRemoteIds: ["1", "snd-2"] }]);
  });

  it("skips servers without pick users, squads without picks and squads the user is not listed in", () => {
    const notListed = { ...squad("c", [pick("1", [])]), members: [] };
    expect(
      send([
        squad("a", [pick("1"), pick("snd-2")]),
        squad("b", []),
        squad("d", undefined),
        notListed,
      ]),
    ).toEqual([]);
  });

  it("sends nothing when the server already lists what the user uses", () => {
    expect(
      send([squad("a", [pick("1", [SELF]), pick("3", [FRIEND])])]),
    ).toEqual([]);
  });

  it("sends the change when the user enables or disables a pick", () => {
    const squads = [squad("a", [pick("1", [SELF]), pick("snd-2", [])])];
    expect(send(squads, { enabled: [] })).toEqual([
      { squadId: "a", enabledRemoteIds: [] },
    ]);
    expect(send(squads)).toEqual([
      { squadId: "a", enabledRemoteIds: ["1", "snd-2"] },
    ]);
  });

  it("does not resend a report the fetched squads do not show yet", () => {
    const squads = [squad("a", [pick("1", []), pick("snd-2", [])])];
    const sent = sentAt("a", ["1", "snd-2"], FETCHED_AT + 1);
    expect(send(squads, { sent })).toEqual([]);
    expect(send(squads, { sent, enabled: ["1"] })).toEqual([
      { squadId: "a", enabledRemoteIds: ["1"] },
    ]);
  });

  it("trusts squads fetched after a report, so a pick removed and added again is reported again", () => {
    const squads = [squad("a", [pick("1", [])])];
    const sent = sentAt("a", ["1"], FETCHED_AT - 1);
    expect(send(squads, { sent })).toEqual([
      { squadId: "a", enabledRemoteIds: ["1"] },
    ]);
  });

  it.each([
    ["the squad's sharing switch", true, false],
    ["the master sharing switch", false, true],
  ])(
    "sends an empty list once when %s is off",
    (_label, shareSkins, sharesInSquad) => {
      const squads = [squad("a", [pick("1", [])], sharesInSquad)];
      expect(send(squads, { shareSkins })).toEqual([
        { squadId: "a", enabledRemoteIds: [] },
      ]);
      expect(
        send(squads, { shareSkins, sent: sentAt("a", [], FETCHED_AT - 1) }),
      ).toEqual([]);
      expect(
        send(squads, { shareSkins, sent: sentAt("a", ["1"], FETCHED_AT - 1) }),
      ).toEqual([{ squadId: "a", enabledRemoteIds: [] }]);
    },
  );
});
