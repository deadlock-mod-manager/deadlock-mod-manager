import { describe, expect, it, mock } from "bun:test";
import type { Squad, SquadMember } from "@deadlock-mods/shared";
import { watchFriendLoadouts } from "./friend-loadouts";

const friend = (
  steamId: string,
  revision: number | null,
  lastSeenAt = "2026-11-28T10:00:00Z",
): SquadMember => ({
  steamId,
  sharesSkins: revision !== null,
  joinedAt: "2026-11-01T10:00:00Z",
  lastSeenAt,
  loadout:
    revision === null
      ? null
      : {
          revision,
          updatedAt: "2026-11-28T10:00:00Z",
          loadout: { version: "1", heroes: [] },
        },
});

const squads = (...members: SquadMember[]): Squad[] => [
  {
    id: "squad",
    name: "Squad",
    ownerSteamId: "76561198000000001",
    expiresAt: null,
    createdAt: "2026-11-01T10:00:00Z",
    members,
  },
];

describe("friend loadout changes", () => {
  it("asks for reception only when a friend's published loadout changes", () => {
    const receive = mock(() => undefined);
    const seen = watchFriendLoadouts(receive);

    seen(squads(friend("a", 1), friend("b", 4)));
    expect(receive).not.toHaveBeenCalled();

    seen(
      squads(
        friend("a", 1, "2026-11-28T10:00:30Z"),
        friend("b", 4, "2026-11-28T10:00:30Z"),
      ),
    );
    expect(receive).not.toHaveBeenCalled();

    seen(squads(friend("a", 2), friend("b", 4)));
    expect(receive).toHaveBeenCalledTimes(1);

    seen(squads(friend("a", 2), friend("b", null)));
    expect(receive).toHaveBeenCalledTimes(2);

    seen(squads(friend("a", 2)));
    expect(receive).toHaveBeenCalledTimes(3);

    seen([]);
    expect(receive).toHaveBeenCalledTimes(4);
  });
});
