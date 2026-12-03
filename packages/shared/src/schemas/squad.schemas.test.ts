import { describe, expect, it } from "vitest";
import { z } from "zod";
import { pickRemoteIdSchema, steamId64Schema } from "./loadout.schemas";
import {
  addSquadPickInputSchema,
  createFriendInvitationsInputSchema,
  displayNameSchema,
  lookupUsersInputSchema,
  mainHeroesSchema,
  mainPrioritiesSchema,
  MAX_FRIEND_INVITATION_BATCH,
  MAX_PICK_NOTE_LENGTH,
  MAX_SQUAD_PICKS,
  MAX_CO_PLAYERS,
  MAX_USER_LOOKUP_BATCH,
  setPickUsesInputSchema,
  squadMemberSchema,
  squadSchema,
  updateProfileInputSchema,
  updateSquadPickInputSchema,
  updateStatusInputSchema,
} from "./squad.schemas";

const member = {
  steamId: "76561190000000001",
  sharesSkins: true,
  joinedAt: "2026-01-01T00:00:00.000Z",
  loadout: null,
};

describe("squadMemberSchema", () => {
  it("accepts a member from an older server without lastSeenAt", () => {
    expect(squadMemberSchema.parse(member).lastSeenAt).toBeUndefined();
  });

  it("accepts lastSeenAt as an ISO string or null", () => {
    const seen = "2026-01-01T00:01:00.000Z";
    expect(
      squadMemberSchema.parse({ ...member, lastSeenAt: seen }).lastSeenAt,
    ).toBe(seen);
    expect(
      squadMemberSchema.parse({ ...member, lastSeenAt: null }).lastSeenAt,
    ).toBeNull();
  });

  it("rejects a non-string lastSeenAt", () => {
    expect(
      squadMemberSchema.safeParse({ ...member, lastSeenAt: 1 }).success,
    ).toBe(false);
  });
});

const sync10SquadSchema = z.object({
  id: z.string(),
  name: z.string(),
  ownerSteamId: steamId64Schema,
  expiresAt: z.string().nullable(),
  createdAt: z.string(),
  members: z.array(squadMemberSchema),
});

const sync10Squad = {
  id: "squad-1",
  name: "Friday",
  ownerSteamId: member.steamId,
  expiresAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  members: [member],
};

const pick = {
  remoteId: "snd-42",
  note: "Great on Haze",
  addedBy: member.steamId,
  addedAt: "2026-01-02T00:00:00.000Z",
};

const invitation = {
  steamId: "76561190000000002",
  expiresAt: "2026-01-08T00:00:00.000Z",
};

const usedPick = { ...pick, usedBy: [member.steamId] };

const sync11Squad = {
  ...sync10Squad,
  picks: [usedPick],
  invitations: [invitation],
};

describe("squadSchema", () => {
  it("keeps picks with their users and the owner's invitations", () => {
    const parsed = squadSchema.parse(sync11Squad);
    expect(parsed.picks).toEqual([usedPick]);
    expect(parsed.invitations).toEqual([invitation]);
  });

  it("still parses a squad from a sync.10 server", () => {
    const parsed = squadSchema.parse(sync10Squad);
    expect(parsed).not.toHaveProperty("picks");
    expect(parsed).not.toHaveProperty("invitations");
  });

  it("still parses a pick from a server that does not report its users", () => {
    const parsed = squadSchema.parse({ ...sync10Squad, picks: [pick] });
    expect(parsed.picks?.[0]).not.toHaveProperty("usedBy");
  });

  it("is stripped of picks, their users and invitations by the sync.10 schema", () => {
    const parsed = sync10SquadSchema.parse(sync11Squad);
    expect(parsed).toEqual(sync10Squad);
  });

  it("loses only usedBy in a client that shipped picks without it", () => {
    const pickWithoutUsersSchema = z.object({
      remoteId: z.string().min(1).max(32),
      note: z.string().nullable(),
      addedBy: steamId64Schema,
      addedAt: z.string(),
    });
    expect(pickWithoutUsersSchema.parse(usedPick)).toEqual(pick);
  });

  it("rejects a pick user that is not a SteamID64", () => {
    expect(
      squadSchema.safeParse({
        ...sync10Squad,
        picks: [{ ...pick, usedBy: ["12345"] }],
      }).success,
    ).toBe(false);
  });
});

describe("setPickUsesInputSchema", () => {
  it.each([
    [[], true],
    [["1", "snd-42"], true],
    [
      Array.from({ length: MAX_SQUAD_PICKS }, (_, index) => String(index + 1)),
      true,
    ],
    [
      Array.from({ length: MAX_SQUAD_PICKS + 1 }, (_, index) =>
        String(index + 1),
      ),
      false,
    ],
    [["local-abc"], false],
  ])("with %j gives success %s", (enabledRemoteIds, success) => {
    expect(setPickUsesInputSchema.safeParse({ enabledRemoteIds }).success).toBe(
      success,
    );
  });
});

describe("updateSquadPickInputSchema", () => {
  it("trims the note, takes null, and rejects one over the limit", () => {
    expect(updateSquadPickInputSchema.parse({ note: "  Use it  " }).note).toBe(
      "Use it",
    );
    expect(updateSquadPickInputSchema.parse({ note: null }).note).toBeNull();
    expect(
      updateSquadPickInputSchema.safeParse({
        note: "n".repeat(MAX_PICK_NOTE_LENGTH + 1),
      }).success,
    ).toBe(false);
  });
});

describe("pickRemoteIdSchema", () => {
  it.each(["1", "734479", "snd-42", "999999999999"])("accepts %j", (id) => {
    expect(pickRemoteIdSchema.safeParse(id).success).toBe(true);
  });

  it.each(["", "0", "012", "snd-", "SND-42", "mod-42", "1000000000000", "1a"])(
    "rejects %j",
    (id) => {
      expect(pickRemoteIdSchema.safeParse(id).success).toBe(false);
    },
  );
});

describe("addSquadPickInputSchema", () => {
  it("trims the note and accepts it at the length limit", () => {
    const note = "n".repeat(MAX_PICK_NOTE_LENGTH);
    expect(
      addSquadPickInputSchema.parse({ remoteId: "1", note: ` ${note} ` }).note,
    ).toBe(note);
  });

  it("rejects a note over the length limit", () => {
    const note = "n".repeat(MAX_PICK_NOTE_LENGTH + 1);
    expect(
      addSquadPickInputSchema.safeParse({ remoteId: "1", note }).success,
    ).toBe(false);
  });
});

const steamIds = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    `7656119${index}`.padEnd(17, "0"),
  );

describe("updateProfileInputSchema", () => {
  const sync10UpdateProfileSchema = z
    .object({
      displayName: displayNameSchema.optional(),
      mains: mainHeroesSchema.optional(),
      mainPriorities: mainPrioritiesSchema.optional(),
    })
    .refine(
      (input) =>
        input.displayName !== undefined ||
        input.mains !== undefined ||
        input.mainPriorities !== undefined,
    );

  it("takes discoverable alone and rejects a non-boolean one", () => {
    expect(updateProfileInputSchema.parse({ discoverable: false })).toEqual({
      discoverable: false,
    });
    expect(updateProfileInputSchema.safeParse({}).success).toBe(false);
    expect(
      updateProfileInputSchema.safeParse({ discoverable: "false" }).success,
    ).toBe(false);
  });

  it("is stripped of discoverable by a sync.10 server, which refuses it alone", () => {
    expect(
      sync10UpdateProfileSchema.parse({
        displayName: "Me",
        discoverable: false,
      }),
    ).toEqual({ displayName: "Me" });
    expect(
      sync10UpdateProfileSchema.safeParse({ discoverable: false }).success,
    ).toBe(false);
  });
});

describe("lookupUsersInputSchema", () => {
  it.each([
    [MAX_USER_LOOKUP_BATCH, true],
    [0, false],
    [MAX_USER_LOOKUP_BATCH + 1, false],
  ])("with %i ids gives success %s", (count, success) => {
    expect(
      lookupUsersInputSchema.safeParse({ steamIds: steamIds(count) }).success,
    ).toBe(success);
  });

  it("drops repeated ids, keeping the first order", () => {
    const [first, second] = steamIds(2);
    expect(
      lookupUsersInputSchema.parse({ steamIds: [second, first, second] })
        .steamIds,
    ).toEqual([second, first]);
  });
});

describe("createFriendInvitationsInputSchema", () => {
  it.each([
    [MAX_FRIEND_INVITATION_BATCH, true],
    [0, false],
    [MAX_FRIEND_INVITATION_BATCH + 1, false],
  ])("with %i ids gives success %s", (count, success) => {
    expect(
      createFriendInvitationsInputSchema.safeParse({
        steamIds: steamIds(count),
      }).success,
    ).toBe(success);
  });

  it("rejects an id that is not a SteamID64", () => {
    expect(
      createFriendInvitationsInputSchema.safeParse({ steamIds: ["12345"] })
        .success,
    ).toBe(false);
  });
});

describe("updateStatusInputSchema", () => {
  const teammate = "76561190000000002";

  it("accepts a status from a client that does not send teammates", () => {
    expect(
      updateStatusInputSchema.parse({ inGame: true }).coPlayers,
    ).toBeUndefined();
  });

  it("rejects a teammate that is not a SteamID64", () => {
    expect(
      updateStatusInputSchema.safeParse({ inGame: true, coPlayers: ["123"] })
        .success,
    ).toBe(false);
  });

  it("rejects more teammates than a match holds", () => {
    expect(
      updateStatusInputSchema.safeParse({
        inGame: true,
        coPlayers: Array.from({ length: MAX_CO_PLAYERS + 1 }, () => teammate),
      }).success,
    ).toBe(false);
  });
});
