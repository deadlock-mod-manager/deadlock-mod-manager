import { beforeEach, describe, expect, it, mock } from "bun:test";
import type { Squad } from "@deadlock-mods/shared";

const squad: Squad = {
  id: "squad-1",
  name: "Night owls",
  ownerSteamId: "76561198000000002",
  expiresAt: null,
  createdAt: "2026-11-29T00:00:00.000Z",
  members: [],
};

const calls: string[] = [];
const askBeforeReceiving = mock((squadId: string) => {
  calls.push(`ask:${squadId}`);
});
const acceptFriendInvitation = mock(
  async (_origin: string, squadId: string) => {
    calls.push(`accept:${squadId}`);
    return squad;
  },
);

mock.module("@/lib/store", () => ({
  usePersistedStore: { getState: () => ({ askBeforeReceiving }) },
}));
mock.module("./squads-api", () => ({ acceptFriendInvitation }));

const { acceptInvitation } = await import("./accept-invitation");

beforeEach(() => {
  calls.length = 0;
});

describe("accepting a friend invitation", () => {
  it("marks a stranger's squad ask-only before the server adds the user", async () => {
    await expect(
      acceptInvitation("https://sync.test", {
        squadId: squad.id,
        inviterIsFriend: false,
      }),
    ).resolves.toBe(squad);
    expect(calls).toEqual([`ask:${squad.id}`, `accept:${squad.id}`]);
  });

  it("keeps the usual reception when a Steam friend invited", async () => {
    await acceptInvitation("https://sync.test", {
      squadId: squad.id,
      inviterIsFriend: true,
    });
    expect(calls).toEqual([`accept:${squad.id}`]);
  });
});
