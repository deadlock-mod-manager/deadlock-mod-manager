import { describe, expect, it } from "bun:test";
import type { LoadoutSourceMod } from "./build-loadout";
import { friendsByMod, sharedModIds } from "./shared-mods";
import { ModStatus } from "@/types/mods";

const mod = (remoteId: string): LoadoutSourceMod => ({
  remoteId,
  name: remoteId,
  category: "Skins",
  hero: null,
  status: ModStatus.Downloaded,
  isAudio: false,
});

const friend = (userId: string, remoteIds: string[] | null) => ({
  userId,
  name: userId,
  avatarUrl: null,
  remoteIds,
});

describe("sharedModIds", () => {
  it("lists the user's own catalog mods, not a friend's skin or files friends can't get", () => {
    expect(
      sharedModIds({
        mods: [
          "20",
          "snd-5",
          "wip-7",
          "local-0b0ed2f0-4b5c-4c1b-9d0a-2f3a4b5c6d7e",
          "30",
          "20",
        ].map(mod),
        friendPlacedModIds: new Set(["30"]),
        displacedMods: [mod("10")],
      }),
    ).toEqual(["10", "20", "snd-5"]);
  });
});

describe("friendsByMod", () => {
  it("groups friends by mod and skips one who has not sent a list", () => {
    const users = friendsByMod([
      friend("a", ["1", "2"]),
      friend("b", ["2"]),
      friend("c", null),
    ]);
    expect(users.get("1")?.map(({ userId }) => userId)).toEqual(["a"]);
    expect(users.get("2")?.map(({ userId }) => userId)).toEqual(["a", "b"]);
    expect(users.size).toBe(2);
  });
});
