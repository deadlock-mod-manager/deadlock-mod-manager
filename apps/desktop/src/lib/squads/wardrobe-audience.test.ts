import { describe, expect, it } from "bun:test";
import type { Squad, SquadMember } from "@deadlock-mods/shared";
import { ModCategory } from "@/lib/constants";
import { ModStatus } from "@/types/mods";
import { wardrobeAudience, wardrobeSkinSharing } from "./wardrobe-audience";
import type { WardrobeAudienceInput } from "./wardrobe.types";

const SELF = "76561190000000001";

const member = (
  steamId: string,
  displayName: string,
  extra: Partial<SquadMember> = {},
): SquadMember => ({
  steamId,
  displayName,
  sharesSkins: true,
  joinedAt: "2026-12-01T00:00:00Z",
  loadout: null,
  ...extra,
});

const sharingHaze = (steamId: string, name: string, tier: "high" | "top") =>
  member(steamId, name, {
    mains: ["Haze"],
    mainPriorities: { Haze: tier },
    loadout: {
      revision: 1,
      updatedAt: "2026-12-01T00:00:00Z",
      loadout: {
        version: "1",
        heroes: [
          {
            heroKey: "Haze",
            mods: [{ remoteId: "123", submissionType: "mod" }],
          },
        ],
      },
    },
  });

const squad = (members: SquadMember[]): Squad => ({
  id: "squad",
  name: "Squad",
  ownerSteamId: SELF,
  expiresAt: null,
  createdAt: "2026-12-01T00:00:00Z",
  members,
});

const input = (squads: Squad[]): WardrobeAudienceInput => ({
  hero: "Haze",
  roster: { heroes: ["Haze"], priorities: { Haze: "high" } },
  shareSkins: true,
  look: "shared",
  squads,
  selfSteamId: SELF,
});

describe("wardrobe audience", () => {
  it("does not claim a local, native or friend-placed skin is shared even when another skin is published for the hero", () => {
    const privateIds = [
      "local-550e8400-e29b-41d4-a716-446655440000",
      `source-${"a".repeat(64)}`,
      "456",
    ];
    const profile = {
      mods: ["123", ...privateIds].map((remoteId) => ({
        remoteId,
        name: "Skin",
        hero: null,
        detectedHero: null,
        heroOverride: "Haze",
        category: ModCategory.SKINS,
        status: ModStatus.Installed,
        isAudio: false,
      })),
      friendPlacedModIds: new Set(["456"]),
      displacedMods: [],
      mainHeroes: ["Haze"],
    };
    const audience = input([squad([member(SELF, "Me"), member("2", "Kev")])]);
    const kind = (remoteId: string) =>
      wardrobeAudience({
        ...audience,
        look: wardrobeSkinSharing(profile, audience.hero, remoteId),
      }).kind;
    expect(kind("123")).toBe("squad");
    for (const id of privateIds) expect(kind(id)).toBe("localOnly");
  });

  it("keeps a hero outside the roster private", () => {
    expect(wardrobeAudience({ ...input([]), hero: "Abrams" }).kind).toBe(
      "private",
    );
  });

  it("gives a friend the skin of a member who ranks the hero higher", () => {
    const audience = wardrobeAudience(
      input([
        squad([
          member(SELF, "Me"),
          member("76561190000000002", "Kev"),
          sharingHaze("76561190000000003", "Mina", "top"),
        ]),
      ]),
    );

    expect(audience).toEqual({
      kind: "squad",
      seers: ["Mina"],
      outranked: [{ name: "Kev", by: "Mina" }],
    });
  });

  it("leaves out squads where the user does not share", () => {
    const audience = wardrobeAudience(
      input([
        squad([
          member(SELF, "Me", { sharesSkins: false }),
          member("76561190000000002", "Kev"),
        ]),
      ]),
    );

    expect(audience.kind).toBe("alone");
  });
});
