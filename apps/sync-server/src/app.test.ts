import type { Database } from "bun:sqlite";
import { describe, expect, it } from "bun:test";
import {
  type AddSquadPickInput,
  type CreateFriendInvitationsInput,
  type CreateInviteInput,
  type CreateSquadInput,
  createSquadResponseSchema,
  FRIEND_INVITATION_EXPIRY_HOURS,
  type GameActivity,
  incomingFriendInvitationsResponseSchema,
  type JoinSquadInput,
  type Loadout,
  type LoadoutHero,
  type LoadoutMod,
  type LookupUsersInput,
  lookupUsersResponseSchema,
  type PublishLoadoutInput,
  type SetPickUsesInput,
  type UpdateProfileInput,
  type UpdateStatusInput,
  type UpdateSquadMembershipInput,
  type UpdateSquadPickInput,
  MAX_LOADOUT_BYTES,
  MAX_MAIN_HEROES,
  MAX_PICK_NOTE_LENGTH,
  MAX_SQUAD_MEMBERS,
  MAX_SQUAD_PICKS,
  MAX_SQUADS_PER_USER,
  ownLoadoutSchema,
  squadInviteSchema,
  squadSchema,
  squadsResponseSchema,
} from "@deadlock-mods/shared";
import { createApp } from "./app";
import { openDatabase } from "./db/database";

const steamId = (n: number) => `7656119${String(n).padStart(10, "0")}`;
const ALICE = steamId(1);
const BOB = steamId(2);
const CAROL = steamId(3);
const UNLISTED = steamId(99);
const HOUR_MS = 60 * 60 * 1000;
const PICK_WINDOW_MS = 10 * 60 * 1000;
const START = Date.parse("2026-01-01T00:00:00Z");

type RequestBody =
  | CreateSquadInput
  | JoinSquadInput
  | CreateInviteInput
  | UpdateSquadMembershipInput
  | UpdateProfileInput
  | UpdateStatusInput
  | PublishLoadoutInput
  | AddSquadPickInput
  | UpdateSquadPickInput
  | SetPickUsesInput
  | CreateFriendInvitationsInput
  | LookupUsersInput;

const setup = (accessMode: "strict" | "closed" | "open" = "closed") => {
  let time = START;
  const db = openDatabase(":memory:");
  const allowedSteamIds = new Set([ALICE, BOB, CAROL]);
  const app = createApp({
    db,
    publicUrl: "https://sync.example.com",
    accessMode,
    allowedSteamIds,
    resolveSteamId: async (c) => c.req.header("x-steam-id") ?? null,
    resolveClientIp: (c) => c.req.header("x-client-ip") ?? "127.0.0.1",
    verifySteamAssertion: async () => false,
    clock: () => time,
  });

  const advance = (ms: number) => {
    time += ms;
  };

  const call = (
    caller: string,
    method: string,
    path: string,
    body?: RequestBody,
  ) =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json", "x-steam-id": caller },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  const createSquad = async (
    owner: string,
    durationHours: number | null = null,
  ) => {
    const res = await call(owner, "POST", "/v1/squads", {
      name: "Squad",
      durationHours,
    });
    expect(res.status).toBe(201);
    return createSquadResponseSchema.parse(await res.json());
  };

  const createInvite = async (
    owner: string,
    squadId: string,
    expiresInHours: number,
    maxUses: number | null,
  ) => {
    const res = await call(owner, "POST", `/v1/squads/${squadId}/invites`, {
      expiresInHours,
      maxUses,
    });
    expect(res.status).toBe(201);
    return squadInviteSchema.parse(await res.json()).code;
  };

  const join = (caller: string, code: string) =>
    call(caller, "POST", "/v1/squads/join", { code });

  const squadsOf = async (caller: string) => {
    const res = await call(caller, "GET", "/v1/squads");
    expect(res.status).toBe(200);
    return squadsResponseSchema.parse(await res.json());
  };

  const publish = (caller: string, heroes: LoadoutHero[]) =>
    call(caller, "PUT", "/v1/loadout", { loadout: { version: "1", heroes } });

  const addPick = (
    caller: string,
    squadId: string,
    remoteId: string,
    note: string | null = null,
  ) => call(caller, "POST", `/v1/squads/${squadId}/picks`, { remoteId, note });

  const usePicks = (
    caller: string,
    squadId: string,
    enabledRemoteIds: string[],
  ) =>
    call(caller, "PUT", `/v1/squads/${squadId}/picks/uses`, {
      enabledRemoteIds,
    });

  const editNote = (
    caller: string,
    squadId: string,
    remoteId: string,
    note: string | null,
  ) =>
    call(caller, "PATCH", `/v1/squads/${squadId}/picks/${remoteId}`, { note });

  const inviteFriends = (owner: string, squadId: string, steamIds: string[]) =>
    call(owner, "POST", `/v1/squads/${squadId}/invitations`, { steamIds });

  const revokeInvitation = (owner: string, squadId: string, invitee: string) =>
    call(owner, "DELETE", `/v1/squads/${squadId}/invitations/${invitee}`);

  const incoming = async (caller: string) => {
    const res = await call(caller, "GET", "/v1/invitations");
    expect(res.status).toBe(200);
    return incomingFriendInvitationsResponseSchema.parse(await res.json());
  };

  const accept = (caller: string, squadId: string) =>
    call(caller, "POST", `/v1/invitations/${squadId}/accept`);

  const decline = (caller: string, squadId: string) =>
    call(caller, "DELETE", `/v1/invitations/${squadId}`);

  return {
    db,
    app,
    allowedSteamIds,
    advance,
    call,
    createSquad,
    createInvite,
    join,
    squadsOf,
    publish,
    addPick,
    usePicks,
    editNote,
    inviteFriends,
    revokeInvitation,
    incoming,
    accept,
    decline,
  };
};

const countRows = (db: Database, table: string) =>
  db
    .query<{ count: number }, []>(`SELECT COUNT(*) AS count FROM ${table}`)
    .get()?.count;

const withMod = (mod: LoadoutMod): LoadoutHero[] => [
  { heroKey: "haze", mods: [mod] },
];

const hazeSkin: LoadoutHero[] = [
  { heroKey: "haze", mods: [{ remoteId: "1", submissionType: "mod" }] },
];

/** MAX_RESPONSE_BYTES in apps/desktop/src-tauri/src/commands/sync.rs. */
const DESKTOP_MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
/** JSON escapes it as six bytes, the most one character of a capped string can cost. */
const CONTROL_CHAR = "\u0001";

const loadoutBytes = (loadout: Loadout) =>
  new TextEncoder().encode(JSON.stringify(loadout)).length;

/** A valid loadout of exactly MAX_LOADOUT_BYTES. */
const largestLoadout = (): Loadout => {
  const mods: LoadoutMod[] = [];
  const loadout: Loadout = {
    version: "1",
    heroes: [{ heroKey: "haze", mods }],
  };
  while (loadoutBytes(loadout) < MAX_LOADOUT_BYTES) {
    mods.push({
      remoteId: `snd-${100_000_000_000 + mods.length}`,
      submissionType: "mod",
      selectedFiles: Array.from({ length: 20 }, (_, file) =>
        String(file).padEnd(255, "x"),
      ),
    });
  }
  while (loadoutBytes(loadout) > MAX_LOADOUT_BYTES) {
    const over = loadoutBytes(loadout) - MAX_LOADOUT_BYTES;
    const files = mods.at(-1)?.selectedFiles;
    const last = files?.pop();
    if (last === undefined) mods.pop();
    else if (last.length > over) files?.push(last.slice(0, -over));
  }
  return loadout;
};

describe("admission", () => {
  it("serves health without identity and rejects other requests without one", async () => {
    const { app } = setup();
    expect((await app.request("/health")).status).toBe(200);
    expect((await app.request("/v1/squads")).status).toBe(401);
  });

  it("reports degraded health with 503 once a write probe fails, probing at most every 30 seconds", async () => {
    const { app, db, advance } = setup();
    expect(await (await app.request("/health")).json()).toEqual({
      status: "ok",
    });

    db.run("PRAGMA query_only = ON");
    expect((await app.request("/health")).status).toBe(200);
    advance(30_000);
    const degraded = await app.request("/health");
    expect(degraded.status).toBe(503);
    expect(await degraded.json()).toEqual({ status: "degraded" });

    db.run("PRAGMA query_only = OFF");
    advance(30_000);
    expect((await app.request("/health")).status).toBe(200);
  });

  it("identifies itself on /info to anyone, exposing nothing else", async () => {
    const { app } = setup("strict");
    const res = await app.request("/info");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    expect(await res.json()).toStrictEqual({
      app: "deadlock-mod-manager-sync",
      protocol: 1,
      auth: "steam-openid",
    });
  });

  it("limits an unlisted account to joining until it belongs to a live squad", async () => {
    const { call, createSquad, join, publish, advance } = setup();
    const createOwn = () =>
      call(UNLISTED, "POST", "/v1/squads", {
        name: "Mine",
        durationHours: null,
      });
    const outsiderStatuses = async () => [
      (await call(UNLISTED, "GET", "/v1/squads")).status,
      (await call(UNLISTED, "GET", "/v1/loadout")).status,
      (await publish(UNLISTED, hazeSkin)).status,
      (await createOwn()).status,
    ];

    expect(await outsiderStatuses()).toEqual([403, 403, 403, 403]);
    expect((await join(UNLISTED, "x".repeat(20))).status).toBe(404);

    const { invite } = await createSquad(ALICE, 1);
    expect((await join(UNLISTED, invite.code)).status).toBe(200);
    expect((await call(UNLISTED, "GET", "/v1/squads")).status).toBe(200);
    expect((await publish(UNLISTED, hazeSkin)).status).toBe(200);
    expect((await createOwn()).status).toBe(403);

    advance(2 * HOUR_MS);
    expect(await outsiderStatuses()).toEqual([403, 403, 403, 403]);
  });

  it("cuts an unlisted member off once it leaves or is kicked from its last squad", async () => {
    const { call, createSquad, join } = setup();
    const first = await createSquad(ALICE);
    const second = await createSquad(BOB);
    await join(UNLISTED, first.invite.code);
    await join(UNLISTED, second.invite.code);
    const listStatus = async () =>
      (await call(UNLISTED, "GET", "/v1/squads")).status;

    const leave = await call(
      UNLISTED,
      "POST",
      `/v1/squads/${first.squad.id}/leave`,
    );
    expect(leave.status).toBe(204);
    expect(await listStatus()).toBe(200);

    const kick = await call(
      BOB,
      "DELETE",
      `/v1/squads/${second.squad.id}/members/${UNLISTED}`,
    );
    expect(kick.status).toBe(204);
    expect(await listStatus()).toBe(403);
  });

  it("refuses an unlisted account everywhere in strict mode, invite code included", async () => {
    const { createSquad, call } = setup("strict");
    const squad = await createSquad(ALICE);
    const joined = await call(UNLISTED, "POST", "/v1/squads/join", {
      code: squad.invite.code,
    });
    expect(joined.status).toBe(403);
    expect((await call(UNLISTED, "GET", "/v1/squads")).status).toBe(403);
    expect((await call(BOB, "GET", "/v1/squads")).status).toBe(200);
  });

  it("fully admits every signed-in account in open mode", async () => {
    const { call } = setup("open");
    const created = await call(UNLISTED, "POST", "/v1/squads", {
      name: "Open server",
      durationHours: null,
    });
    expect(created.status).toBe(201);
  });
});

describe("loadout access", () => {
  it("shows a loadout only through a shared squad where its owner shares skins", async () => {
    const { createSquad, join, squadsOf, publish, call } = setup();
    const first = await createSquad(ALICE);
    await join(BOB, first.invite.code);
    const second = await createSquad(BOB);
    await join(CAROL, second.invite.code);
    await publish(BOB, hazeSkin);
    await publish(CAROL, hazeSkin);

    const loadoutsSeenBy = async (viewer: string) =>
      (await squadsOf(viewer)).flatMap((squad) =>
        squad.members
          .filter((member) => member.loadout !== null)
          .map((member) => `${squad.id}:${member.steamId}`),
      );

    expect(await loadoutsSeenBy(ALICE)).toEqual([`${first.squad.id}:${BOB}`]);
    expect(await loadoutsSeenBy(CAROL)).toEqual([
      `${second.squad.id}:${BOB}`,
      `${second.squad.id}:${CAROL}`,
    ]);

    const toggle = await call(BOB, "PATCH", `/v1/squads/${first.squad.id}/me`, {
      sharesSkins: false,
    });
    expect(toggle.status).toBe(204);

    expect(await loadoutsSeenBy(ALICE)).toEqual([]);
    const [aliceView] = await squadsOf(ALICE);
    expect(aliceView?.members).toContainEqual(
      expect.objectContaining({
        steamId: BOB,
        sharesSkins: false,
        loadout: null,
      }),
    );
    expect(await loadoutsSeenBy(CAROL)).toContain(`${second.squad.id}:${BOB}`);
  });

  it("hides expired squads and deletes them lazily", async () => {
    const { db, advance, createSquad, join, squadsOf } = setup();
    const { invite } = await createSquad(ALICE, 1);
    await join(BOB, invite.code);

    advance(2 * HOUR_MS);
    expect(await squadsOf(BOB)).toEqual([]);
    expect(countRows(db, "squads")).toBe(0);
    expect((await join(CAROL, invite.code)).status).toBe(404);
  });

  it("treats an expired squad the purge could not delete as gone", async () => {
    const { db, advance, call, createSquad, join, squadsOf } = setup();
    const { squad, invite } = await createSquad(ALICE, 1);
    const inviteCode = (
      await call(ALICE, "POST", `/v1/squads/${squad.id}/invites`, {
        expiresInHours: 24,
        maxUses: null,
      })
    ).status;
    expect(inviteCode).toBe(201);
    expect((await join(UNLISTED, invite.code)).status).toBe(200);

    advance(2 * HOUR_MS);
    db.run("PRAGMA query_only = ON");
    expect(await squadsOf(ALICE)).toEqual([]);
    expect((await call(UNLISTED, "GET", "/v1/squads")).status).toBe(403);
    expect(
      (
        await call(ALICE, "PATCH", `/v1/squads/${squad.id}/me`, {
          sharesSkins: false,
        })
      ).status,
    ).toBe(404);
    expect((await call(ALICE, "DELETE", `/v1/squads/${squad.id}`)).status).toBe(
      404,
    );
    expect((await join(CAROL, invite.code)).status).toBe(404);
    db.run("PRAGMA query_only = OFF");
    expect(countRows(db, "squads")).toBe(1);
  });

  it("removes access after a kick or a leave, and hands ownership to the oldest member", async () => {
    const { createSquad, join, squadsOf, call } = setup();
    const { squad, invite } = await createSquad(ALICE);
    await join(BOB, invite.code);
    await join(CAROL, invite.code);

    const memberKick = await call(
      BOB,
      "DELETE",
      `/v1/squads/${squad.id}/members/${CAROL}`,
    );
    expect(memberKick.status).toBe(403);

    const kick = await call(
      ALICE,
      "DELETE",
      `/v1/squads/${squad.id}/members/${CAROL}`,
    );
    expect(kick.status).toBe(204);
    expect(await squadsOf(CAROL)).toEqual([]);
    expect((await join(CAROL, invite.code)).status).toBe(404);
    expect(
      (await call(CAROL, "POST", `/v1/squads/${squad.id}/leave`)).status,
    ).toBe(404);

    expect(
      (await call(ALICE, "POST", `/v1/squads/${squad.id}/leave`)).status,
    ).toBe(204);
    expect(await squadsOf(ALICE)).toEqual([]);
    const [bobView] = await squadsOf(BOB);
    expect(bobView?.ownerSteamId).toBe(BOB);
    expect(bobView?.members.map((member) => member.steamId)).toEqual([BOB]);

    await call(BOB, "POST", `/v1/squads/${squad.id}/leave`);
    expect((await call(BOB, "DELETE", `/v1/squads/${squad.id}`)).status).toBe(
      404,
    );
  });

  it("in closed mode hands ownership only to a listed member, deleting the squad when none is left", async () => {
    const { advance, createSquad, createInvite, join, squadsOf, call } =
      setup();
    const { squad, invite } = await createSquad(ALICE);
    await join(UNLISTED, invite.code);
    advance(1);
    await join(BOB, invite.code);

    await call(ALICE, "POST", `/v1/squads/${squad.id}/leave`);
    expect((await squadsOf(UNLISTED))[0]?.ownerSteamId).toBe(BOB);
    expect(
      (
        await call(UNLISTED, "POST", `/v1/squads/${squad.id}/invites`, {
          expiresInHours: 1,
          maxUses: null,
        })
      ).status,
    ).toBe(403);

    const code = await createInvite(BOB, squad.id, 1, null);
    await call(BOB, "POST", `/v1/squads/${squad.id}/leave`);
    expect((await call(UNLISTED, "GET", "/v1/squads")).status).toBe(403);
    expect((await join(CAROL, code)).status).toBe(404);
  });

  it("lets only the owner delete a squad", async () => {
    const { createSquad, join, squadsOf, call } = setup();
    const { squad, invite } = await createSquad(ALICE);
    await join(BOB, invite.code);

    expect((await call(BOB, "DELETE", `/v1/squads/${squad.id}`)).status).toBe(
      403,
    );
    expect((await call(ALICE, "DELETE", `/v1/squads/${squad.id}`)).status).toBe(
      204,
    );
    expect(await squadsOf(BOB)).toEqual([]);
  });
});

describe("invites", () => {
  it("honours max uses without spending a use on an existing member", async () => {
    const { createSquad, createInvite, join } = setup();
    const { squad } = await createSquad(ALICE);
    const code = await createInvite(ALICE, squad.id, 1, 1);

    expect(code.length).toBeGreaterThanOrEqual(16);
    expect((await join(ALICE, code)).status).toBe(200);
    const joined = await join(BOB, code);
    expect(joined.status).toBe(200);
    expect(squadSchema.parse(await joined.json()).id).toBe(squad.id);
    expect((await join(CAROL, code)).status).toBe(404);
  });

  it("rejects an expired invite", async () => {
    const { advance, createSquad, createInvite, join } = setup();
    const { squad } = await createSquad(ALICE);
    const code = await createInvite(ALICE, squad.id, 1, null);

    advance(2 * HOUR_MS);
    expect((await join(BOB, code)).status).toBe(404);
  });

  it("lets an owner dropped from the allow-list keep the squad but invite no one", async () => {
    const { allowedSteamIds, call, createSquad, inviteFriends, squadsOf } =
      setup();
    const { squad } = await createSquad(ALICE);
    allowedSteamIds.delete(ALICE);

    const newInvite = await call(
      ALICE,
      "POST",
      `/v1/squads/${squad.id}/invites`,
      {
        expiresInHours: 24,
        maxUses: null,
      },
    );
    expect(newInvite.status).toBe(403);
    expect((await inviteFriends(ALICE, squad.id, [BOB])).status).toBe(403);
    expect((await squadsOf(ALICE)).map(({ id }) => id)).toEqual([squad.id]);
  });

  it("lets only the owner create invites", async () => {
    const { createSquad, join, call } = setup();
    const { squad, invite } = await createSquad(ALICE);
    const body = { expiresInHours: 1, maxUses: 1 };

    const outsider = await call(
      BOB,
      "POST",
      `/v1/squads/${squad.id}/invites`,
      body,
    );
    expect(outsider.status).toBe(404);
    await join(BOB, invite.code);
    const member = await call(
      BOB,
      "POST",
      `/v1/squads/${squad.id}/invites`,
      body,
    );
    expect(member.status).toBe(403);
  });

  it("caps the live invites of a squad, counting neither expired nor used-up ones", async () => {
    const { advance, createSquad, createInvite, join, call } = setup();
    const { squad } = await createSquad(ALICE);
    const oneUse = await createInvite(ALICE, squad.id, 1, 1);
    for (let invite = 2; invite < 10; invite++) {
      await createInvite(ALICE, squad.id, 2, null);
    }
    const createOneMore = () =>
      call(ALICE, "POST", `/v1/squads/${squad.id}/invites`, {
        expiresInHours: 2,
        maxUses: null,
      });
    expect((await createOneMore()).status).toBe(409);

    expect((await join(BOB, oneUse)).status).toBe(200);
    expect((await createOneMore()).status).toBe(201);
    expect((await createOneMore()).status).toBe(409);

    advance(2 * HOUR_MS);
    expect((await createOneMore()).status).toBe(201);
  });

  it("blocks code guessing per Steam account until the window passes", async () => {
    const { advance, createSquad, join } = setup();
    const { invite } = await createSquad(ALICE);
    const wrongCode = "x".repeat(20);

    for (let attempt = 0; attempt < 10; attempt++) {
      expect((await join(BOB, wrongCode)).status).toBe(404);
    }
    expect((await join(BOB, invite.code)).status).toBe(429);
    expect((await join(CAROL, invite.code)).status).toBe(200);

    advance(HOUR_MS);
    expect((await join(BOB, invite.code)).status).toBe(200);
  });
});

const picksSeenBy = async (
  squadsOf: ReturnType<typeof setup>["squadsOf"],
  viewer: string,
) => (await squadsOf(viewer))[0]?.picks;

describe("picks", () => {
  const pickScene = async () => {
    const scene = setup();
    const { squad, invite } = await scene.createSquad(ALICE);
    await scene.join(BOB, invite.code);
    await scene.join(CAROL, invite.code);
    return { ...scene, squad, invite };
  };

  it("shows a member's pick to every member, starting from an empty list", async () => {
    const { addPick, squadsOf, squad } = await pickScene();
    expect(await picksSeenBy(squadsOf, ALICE)).toEqual([]);

    const added = await addPick(BOB, squad.id, "snd-42", "  Great on Haze  ");
    expect(added.status).toBe(201);
    const expected = [
      {
        remoteId: "snd-42",
        note: "Great on Haze",
        addedBy: BOB,
        addedAt: new Date(START).toISOString(),
        usedBy: [],
      },
    ];
    expect(squadSchema.parse(await added.json()).picks).toEqual(expected);
    for (const viewer of [ALICE, BOB, CAROL]) {
      expect(await picksSeenBy(squadsOf, viewer)).toEqual(expected);
    }
  });

  it("answers 404 to a non-member, for adding and removing", async () => {
    const { addPick, call, createSquad, db } = setup("open");
    const { squad } = await createSquad(ALICE);
    await addPick(ALICE, squad.id, "1");

    expect((await addPick(UNLISTED, squad.id, "2")).status).toBe(404);
    expect(
      (await call(UNLISTED, "DELETE", `/v1/squads/${squad.id}/picks/1`)).status,
    ).toBe(404);
    expect((await addPick(ALICE, "missing", "2")).status).toBe(404);
    expect(countRows(db, "squad_picks")).toBe(1);
  });

  it("rejects an invalid id or a note over the limit", async () => {
    const { addPick, squad } = await pickScene();
    expect((await addPick(ALICE, squad.id, "mod-1")).status).toBe(400);
    expect(
      (
        await addPick(
          ALICE,
          squad.id,
          "1",
          "n".repeat(MAX_PICK_NOTE_LENGTH + 1),
        )
      ).status,
    ).toBe(400);
    expect(
      (await addPick(ALICE, squad.id, "1", "n".repeat(MAX_PICK_NOTE_LENGTH)))
        .status,
    ).toBe(201);
  });

  it("keeps the first add of a duplicate, even at the cap", async () => {
    const { addPick, advance, squadsOf, squad } = await pickScene();
    await addPick(ALICE, squad.id, "1", "first");
    advance(1);
    expect((await addPick(BOB, squad.id, "1", "second")).status).toBe(201);
    expect(await picksSeenBy(squadsOf, ALICE)).toEqual([
      {
        remoteId: "1",
        note: "first",
        addedBy: ALICE,
        addedAt: new Date(START).toISOString(),
        usedBy: [],
      },
    ]);

    for (let pick = 2; pick <= MAX_SQUAD_PICKS; pick++) {
      if (pick % 10 === 0) advance(PICK_WINDOW_MS);
      expect((await addPick(ALICE, squad.id, String(pick))).status).toBe(201);
    }
    expect((await addPick(BOB, squad.id, "1")).status).toBe(201);
    expect((await addPick(BOB, squad.id, "999")).status).toBe(409);
    expect(await picksSeenBy(squadsOf, ALICE)).toHaveLength(MAX_SQUAD_PICKS);
  });

  it("throttles adds per Steam account until the window passes", async () => {
    const { addPick, advance, squad } = await pickScene();
    for (let pick = 1; pick <= 10; pick++) {
      expect((await addPick(ALICE, squad.id, String(pick))).status).toBe(201);
    }
    expect((await addPick(ALICE, squad.id, "11")).status).toBe(429);
    expect((await addPick(BOB, squad.id, "11")).status).toBe(201);

    advance(PICK_WINDOW_MS);
    expect((await addPick(ALICE, squad.id, "12")).status).toBe(201);
  });

  it("counts only adds that put a new pick in the squad", async () => {
    const { addPick, call, squad } = await pickScene();
    expect((await addPick(ALICE, squad.id, "1")).status).toBe(201);
    for (let retry = 0; retry < 10; retry++) {
      expect((await addPick(ALICE, squad.id, "1")).status).toBe(201);
      expect(
        (
          await call(ALICE, "POST", `/v1/squads/${squad.id}/picks`, {
            remoteId: "",
            note: null,
          })
        ).status,
      ).toBe(400);
    }
    for (let pick = 2; pick <= 10; pick++) {
      expect((await addPick(ALICE, squad.id, String(pick))).status).toBe(201);
    }
    expect((await addPick(ALICE, squad.id, "11")).status).toBe(429);
  });

  it("lets the adder and the owner remove a pick, and no other member", async () => {
    const { addPick, call, squadsOf, squad } = await pickScene();
    await addPick(BOB, squad.id, "1");
    await addPick(BOB, squad.id, "2");
    const remove = (caller: string, remoteId: string) =>
      call(caller, "DELETE", `/v1/squads/${squad.id}/picks/${remoteId}`);

    expect((await remove(CAROL, "1")).status).toBe(403);
    expect((await remove(BOB, "1")).status).toBe(204);
    expect((await remove(ALICE, "2")).status).toBe(204);
    expect((await remove(ALICE, "2")).status).toBe(404);
    expect(await picksSeenBy(squadsOf, CAROL)).toEqual([]);
  });

  it("purges a member's picks when they leave or are kicked, and all picks with the squad", async () => {
    const { addPick, advance, call, createSquad, db, squad } =
      await pickScene();
    await addPick(BOB, squad.id, "1");
    await addPick(CAROL, squad.id, "2");
    await addPick(ALICE, squad.id, "3");
    const remaining = () =>
      db
        .query<{ remote_id: string }, []>(
          "SELECT remote_id FROM squad_picks ORDER BY remote_id",
        )
        .all()
        .map((row) => row.remote_id);

    await call(BOB, "POST", `/v1/squads/${squad.id}/leave`);
    expect(remaining()).toEqual(["2", "3"]);
    await call(ALICE, "DELETE", `/v1/squads/${squad.id}/members/${CAROL}`);
    expect(remaining()).toEqual(["3"]);
    await call(ALICE, "DELETE", `/v1/squads/${squad.id}`);
    expect(remaining()).toEqual([]);

    const expiring = await createSquad(ALICE, 1);
    await addPick(ALICE, expiring.squad.id, "4");
    advance(2 * HOUR_MS);
    await call(ALICE, "GET", "/v1/squads");
    expect(remaining()).toEqual([]);
  });
});

const usersSeenBy = async (
  squadsOf: ReturnType<typeof setup>["squadsOf"],
  viewer: string,
) =>
  Object.fromEntries(
    ((await squadsOf(viewer))[0]?.picks ?? []).map((pick) => [
      pick.remoteId,
      pick.usedBy,
    ]),
  );

describe("pick users", () => {
  const usesScene = async () => {
    const scene = setup("open");
    const { squad, invite } = await scene.createSquad(ALICE);
    await scene.join(BOB, invite.code);
    await scene.join(CAROL, invite.code);
    for (const remoteId of ["1", "2", "snd-3"]) {
      await scene.addPick(ALICE, squad.id, remoteId);
    }
    return { ...scene, squad };
  };

  it("replaces what the caller uses, skipping repeats and ids that are not picks, and shows it to every member", async () => {
    const { usePicks, squadsOf, squad } = await usesScene();
    expect((await usePicks(CAROL, squad.id, ["1", "2"])).status).toBe(204);
    expect(
      (await usePicks(ALICE, squad.id, ["2", "2", "snd-3", "999"])).status,
    ).toBe(204);
    expect((await usePicks(CAROL, squad.id, ["2"])).status).toBe(204);
    expect((await usePicks(CAROL, squad.id, ["2"])).status).toBe(204);

    const expected = { "1": [], "2": [ALICE, CAROL], "snd-3": [ALICE] };
    for (const viewer of [ALICE, BOB, CAROL]) {
      expect(await usersSeenBy(squadsOf, viewer)).toEqual(expected);
    }

    await usePicks(ALICE, squad.id, []);
    expect(await usersSeenBy(squadsOf, BOB)).toEqual({
      "1": [],
      "2": [CAROL],
      "snd-3": [],
    });
  });

  it("answers 404 to a non-member and 400 to an invalid list", async () => {
    const { db, usePicks, squad } = await usesScene();
    expect((await usePicks(UNLISTED, squad.id, ["1"])).status).toBe(404);
    expect((await usePicks(ALICE, "missing", ["1"])).status).toBe(404);
    expect((await usePicks(ALICE, squad.id, ["local-1"])).status).toBe(400);
    const tooMany = Array.from({ length: MAX_SQUAD_PICKS + 1 }, (_, index) =>
      String(index + 1),
    );
    expect((await usePicks(ALICE, squad.id, tooMany)).status).toBe(400);
    expect(countRows(db, "squad_pick_users")).toBe(0);
  });

  it("forgets what a member uses once they stop sharing skins in the squad, until they report again", async () => {
    const { call, db, usePicks, squadsOf, squad } = await usesScene();
    await usePicks(BOB, squad.id, ["1"]);
    await usePicks(CAROL, squad.id, ["1"]);
    const share = (sharesSkins: boolean) =>
      call(BOB, "PATCH", `/v1/squads/${squad.id}/me`, { sharesSkins });

    await share(false);
    expect(countRows(db, "squad_pick_users")).toBe(1);
    expect((await usePicks(BOB, squad.id, ["1"])).status).toBe(204);
    expect(countRows(db, "squad_pick_users")).toBe(1);
    for (const viewer of [ALICE, BOB]) {
      expect((await usersSeenBy(squadsOf, viewer))["1"]).toEqual([CAROL]);
    }
    await share(true);
    expect((await usersSeenBy(squadsOf, ALICE))["1"]).toEqual([CAROL]);
    await usePicks(BOB, squad.id, ["1"]);
    expect((await usersSeenBy(squadsOf, ALICE))["1"]).toEqual([BOB, CAROL]);
  });

  it("drops the users of a removed pick and of a member who leaves", async () => {
    const { addPick, call, db, usePicks, squadsOf, squad } = await usesScene();
    await usePicks(BOB, squad.id, ["1", "2"]);
    await usePicks(CAROL, squad.id, ["1", "2"]);

    await call(ALICE, "DELETE", `/v1/squads/${squad.id}/picks/1`);
    await addPick(ALICE, squad.id, "1");
    await call(CAROL, "POST", `/v1/squads/${squad.id}/leave`);

    expect(await usersSeenBy(squadsOf, ALICE)).toEqual({
      "2": [BOB],
      "snd-3": [],
      "1": [],
    });
    expect(countRows(db, "squad_pick_users")).toBe(1);
  });

  it("throttles reports per Steam account and squad until the window passes", async () => {
    const { advance, createSquad, usePicks, squad } = await usesScene();
    const other = await createSquad(ALICE);
    for (let report = 0; report < 30; report++) {
      expect((await usePicks(ALICE, squad.id, [])).status).toBe(204);
    }
    expect((await usePicks(ALICE, squad.id, [])).status).toBe(429);
    expect((await usePicks(BOB, squad.id, [])).status).toBe(204);
    expect((await usePicks(ALICE, other.squad.id, [])).status).toBe(204);

    advance(PICK_WINDOW_MS);
    expect((await usePicks(ALICE, squad.id, [])).status).toBe(204);
  });
});

describe("pick notes", () => {
  const noteScene = async () => {
    const scene = setup("open");
    const { squad, invite } = await scene.createSquad(ALICE);
    await scene.join(BOB, invite.code);
    await scene.join(CAROL, invite.code);
    await scene.addPick(BOB, squad.id, "1", "first");
    return { ...scene, squad };
  };

  const noteSeenBy = async (
    squadsOf: ReturnType<typeof setup>["squadsOf"],
    viewer: string,
  ) => (await picksSeenBy(squadsOf, viewer))?.[0]?.note;

  it("lets the adder and the owner change the note, and no other member", async () => {
    const { editNote, squadsOf, squad } = await noteScene();
    expect((await editNote(CAROL, squad.id, "1", "mine")).status).toBe(403);
    expect(await noteSeenBy(squadsOf, ALICE)).toBe("first");

    expect((await editNote(BOB, squad.id, "1", "  by Bob  ")).status).toBe(204);
    expect(await noteSeenBy(squadsOf, CAROL)).toBe("by Bob");
    expect((await editNote(ALICE, squad.id, "1", "by Alice")).status).toBe(204);
    expect(await noteSeenBy(squadsOf, CAROL)).toBe("by Alice");
    expect((await picksSeenBy(squadsOf, CAROL))?.[0]?.addedBy).toBe(BOB);
  });

  it("clears the note when it is null or blank", async () => {
    const { editNote, squadsOf, squad } = await noteScene();
    await editNote(BOB, squad.id, "1", "   ");
    expect(await noteSeenBy(squadsOf, ALICE)).toBeNull();
    await editNote(BOB, squad.id, "1", "again");
    await editNote(BOB, squad.id, "1", null);
    expect(await noteSeenBy(squadsOf, ALICE)).toBeNull();
  });

  it("answers 404 to a non-member or a missing pick, and 400 to a note over the limit", async () => {
    const { editNote, squadsOf, squad } = await noteScene();
    expect((await editNote(UNLISTED, squad.id, "1", "x")).status).toBe(404);
    expect((await editNote(ALICE, "missing", "1", "x")).status).toBe(404);
    expect((await editNote(ALICE, squad.id, "2", "x")).status).toBe(404);
    expect(
      (
        await editNote(
          ALICE,
          squad.id,
          "1",
          "n".repeat(MAX_PICK_NOTE_LENGTH + 1),
        )
      ).status,
    ).toBe(400);
    expect(await noteSeenBy(squadsOf, ALICE)).toBe("first");
  });

  it("throttles edits per Steam account until the window passes", async () => {
    const { advance, editNote, squad } = await noteScene();
    for (let edit = 0; edit < 10; edit++) {
      expect((await editNote(BOB, squad.id, "1", `edit ${edit}`)).status).toBe(
        204,
      );
    }
    expect((await editNote(BOB, squad.id, "1", "one more")).status).toBe(429);
    expect((await editNote(ALICE, squad.id, "1", "owner")).status).toBe(204);

    advance(PICK_WINDOW_MS);
    expect((await editNote(BOB, squad.id, "1", "later")).status).toBe(204);
  });
});

describe("caps", () => {
  it("caps squad size", async () => {
    const { createSquad, join } = setup();
    const { invite } = await createSquad(ALICE);
    for (let member = 1; member < MAX_SQUAD_MEMBERS; member++) {
      expect((await join(steamId(100 + member), invite.code)).status).toBe(200);
    }
    expect((await join(BOB, invite.code)).status).toBe(409);
  });

  it("caps the squads one user belongs to", async () => {
    const { createSquad, call } = setup();
    for (let squad = 0; squad < MAX_SQUADS_PER_USER; squad++) {
      await createSquad(ALICE);
    }
    const res = await call(ALICE, "POST", "/v1/squads", {
      name: "One too many",
      durationHours: null,
    });
    expect(res.status).toBe(409);
  });

  it("trims squad names and rejects blank or long ones", async () => {
    const { call } = setup();
    const create = (name: string) =>
      call(ALICE, "POST", "/v1/squads", { name, durationHours: null });

    const created = await create("  Friday stack  ");
    expect(
      createSquadResponseSchema.parse(await created.json()).squad.name,
    ).toBe("Friday stack");
    expect((await create("   ")).status).toBe(400);
    expect((await create("x".repeat(41))).status).toBe(400);
  });

  it("fits the squad list within the desktop's response cap by the caps alone", () => {
    expect(
      MAX_SQUADS_PER_USER * MAX_SQUAD_MEMBERS * MAX_LOADOUT_BYTES,
    ).toBeLessThan(DESKTOP_MAX_RESPONSE_BYTES);
  });

  it("fits the squad list within the desktop's response cap with every squad full and padded", async () => {
    const { advance, call, join, publish, addPick, usePicks, inviteFriends } =
      setup("open");
    const [caller = ALICE, ...others] = Array.from(
      { length: MAX_SQUAD_MEMBERS },
      (_, member) => steamId(200 + member),
    );
    const invitees = Array.from({ length: MAX_SQUAD_MEMBERS }, (_, invitee) =>
      steamId(500 + invitee),
    );
    const mains = Array.from({ length: MAX_MAIN_HEROES }, (_, hero) =>
      String(hero).padEnd(64, CONTROL_CHAR),
    );
    const mainPriorities: Record<string, "top"> = {};
    for (const hero of mains) mainPriorities[hero] = "top";
    const heroes = largestLoadout().heroes;

    for (let squad = 0; squad < MAX_SQUADS_PER_USER; squad++) {
      const res = await call(caller, "POST", "/v1/squads", {
        name: CONTROL_CHAR.repeat(40),
        durationHours: null,
      });
      const { squad: created, invite } = createSquadResponseSchema.parse(
        await res.json(),
      );
      for (const member of others) {
        expect((await join(member, invite.code)).status).toBe(200);
      }
      const pickIds = Array.from(
        { length: MAX_SQUAD_PICKS },
        (_, pick) => `snd-${900_000_000_000 + pick}`,
      );
      for (const [pick, remoteId] of pickIds.entries()) {
        if (pick % 10 === 0) advance(PICK_WINDOW_MS);
        const added = await addPick(
          caller,
          created.id,
          remoteId,
          CONTROL_CHAR.repeat(MAX_PICK_NOTE_LENGTH),
        );
        expect(added.status).toBe(201);
      }
      for (const member of [caller, ...others]) {
        expect((await usePicks(member, created.id, pickIds)).status).toBe(204);
      }
      advance(HOUR_MS);
      expect((await inviteFriends(caller, created.id, invitees)).status).toBe(
        204,
      );
    }
    for (const member of [caller, ...others]) {
      expect((await publish(member, heroes)).status).toBe(200);
      const profile = await call(member, "PUT", "/v1/me", {
        displayName: CONTROL_CHAR.repeat(32),
        mains,
        mainPriorities,
      });
      expect(profile.status).toBe(204);
      const status = await call(member, "PUT", "/v1/me/status", {
        inGame: true,
        activity: { phase: "match", heroKey: CONTROL_CHAR.repeat(64) },
      });
      expect(status.status).toBe(204);
    }

    const body = await (await call(caller, "GET", "/v1/squads")).text();
    const squads = squadsResponseSchema.parse(JSON.parse(body));
    const members = squads.flatMap((squad) => squad.members);
    expect(members).toHaveLength(MAX_SQUADS_PER_USER * MAX_SQUAD_MEMBERS);
    expect(members.filter((member) => member.loadout === null)).toEqual([]);
    expect(members.filter((member) => member.inGame !== true)).toEqual([]);
    const picks = squads.flatMap((squad) => squad.picks ?? []);
    expect(picks).toHaveLength(MAX_SQUADS_PER_USER * MAX_SQUAD_PICKS);
    expect(picks.flatMap((pick) => pick.usedBy ?? [])).toHaveLength(
      MAX_SQUADS_PER_USER * MAX_SQUAD_PICKS * MAX_SQUAD_MEMBERS,
    );
    expect(squads.flatMap((squad) => squad.invitations ?? [])).toHaveLength(
      MAX_SQUADS_PER_USER * MAX_SQUAD_MEMBERS,
    );
    expect(new TextEncoder().encode(body).length).toBeLessThan(
      DESKTOP_MAX_RESPONSE_BYTES,
    );
  });

  it("rejects request bodies over the size limit", async () => {
    const { app } = setup();
    const res = await app.request("/v1/loadout", {
      method: "PUT",
      headers: { "content-type": "application/json", "x-steam-id": ALICE },
      body: "x".repeat(2 * MAX_LOADOUT_BYTES + 1),
    });
    expect(res.status).toBe(413);
  });
});

describe("own loadout", () => {
  it("rejects a mod id outside the catalog and file names that climb out", async () => {
    const { publish } = setup();
    const refused: LoadoutMod[] = [
      { remoteId: "wip-1", submissionType: "mod" },
      { remoteId: "1", submissionType: "mod", selectedFiles: ["../a.zip"] },
      {
        remoteId: "1",
        submissionType: "mod",
        selectedFiles: ["a.zip"],
        selectedVpks: [{ archive: "a.zip", path: "blue/../../pak01_dir.vpk" }],
      },
    ];
    for (const mod of refused) {
      expect((await publish(ALICE, withMod(mod))).status).toBe(400);
    }
    const nested: LoadoutMod = {
      remoteId: "snd-7",
      submissionType: "sound",
      selectedFiles: ["a.zip"],
      selectedVpks: [{ archive: "a.zip", path: "blue/pak01_dir.vpk" }],
    };
    expect((await publish(ALICE, withMod(nested))).status).toBe(200);
  });

  it("throttles publishes per Steam account until the window passes", async () => {
    const { advance, createSquad, publish } = setup();
    await createSquad(ALICE);
    for (let attempt = 0; attempt < 60; attempt++) {
      expect((await publish(ALICE, hazeSkin)).status).toBe(200);
    }
    expect((await publish(ALICE, hazeSkin)).status).toBe(429);
    expect((await publish(BOB, hazeSkin)).status).toBe(200);

    advance(PICK_WINDOW_MS);
    expect((await publish(ALICE, hazeSkin)).status).toBe(200);
  });

  it("bumps the revision on every publish, including a clearing one", async () => {
    const { call, publish } = setup();
    expect((await call(ALICE, "GET", "/v1/loadout")).status).toBe(404);

    const revisions: number[] = [];
    for (const heroes of [hazeSkin, hazeSkin, []]) {
      const res = await publish(ALICE, heroes);
      revisions.push(ownLoadoutSchema.parse(await res.json()).revision);
    }
    expect(revisions).toEqual([1, 2, 3]);

    const own = ownLoadoutSchema.parse(
      await (await call(ALICE, "GET", "/v1/loadout")).json(),
    );
    expect(own.revision).toBe(3);
    expect(own.loadout.heroes).toEqual([]);
  });

  it("serves a stored loadout the schema now rejects as none, keeping the rest of the squad", async () => {
    const { db, call, createSquad, join, squadsOf, publish } = setup();
    const { invite } = await createSquad(ALICE);
    await join(BOB, invite.code);
    await publish(ALICE, hazeSkin);
    await publish(BOB, hazeSkin);
    db.run("UPDATE loadouts SET loadout = ? WHERE steam_id = ?", [
      JSON.stringify({ version: "1", heroes: [{ heroKey: "", mods: [] }] }),
      BOB,
    ]);

    const [squad] = await squadsOf(ALICE);
    expect(
      squad?.members.map((member) => member.loadout?.loadout ?? null),
    ).toEqual([{ version: "1", heroes: hazeSkin }, null]);
    expect((await call(BOB, "GET", "/v1/loadout")).status).toBe(404);
  });
});

const lastSeenOf = (db: Database, id: string) =>
  db
    .query<{ last_seen_at: number | null }, [string]>(
      "SELECT last_seen_at FROM users WHERE steam_id = ?",
    )
    .get(id)?.last_seen_at;

describe("presence", () => {
  const SEEN_INTERVAL_MS = 30_000;

  it("stamps authenticated requests at most once per 30 seconds", async () => {
    const { db, advance, call } = setup();
    await call(ALICE, "GET", "/v1/squads");
    expect(lastSeenOf(db, ALICE)).toBe(START);

    advance(SEEN_INTERVAL_MS - 1);
    await call(ALICE, "GET", "/v1/squads");
    expect(lastSeenOf(db, ALICE)).toBe(START);

    advance(1);
    await call(ALICE, "GET", "/v1/squads");
    expect(lastSeenOf(db, ALICE)).toBe(START + SEEN_INTERVAL_MS);
  });

  it("does not stamp unauthenticated requests or accounts refused in strict mode", async () => {
    const { db, app, call } = setup("strict");
    await app.request("/v1/squads");
    await call(UNLISTED, "GET", "/v1/squads");

    expect(countRows(db, "users")).toBe(0);
    await call(BOB, "GET", "/v1/squads");
    expect(lastSeenOf(db, UNLISTED)).toBeUndefined();
    expect(lastSeenOf(db, BOB)).toBe(START);
  });

  it("shows last seen only for members who share skins, and for the caller", async () => {
    const { advance, call, createSquad, join, squadsOf } = setup();
    const { squad, invite } = await createSquad(ALICE);
    await join(BOB, invite.code);
    await join(CAROL, invite.code);
    advance(SEEN_INTERVAL_MS);
    await call(BOB, "GET", "/v1/squads");
    await call(CAROL, "PATCH", `/v1/squads/${squad.id}/me`, {
      sharesSkins: false,
    });

    const lastSeenBy = async (viewer: string) => {
      const [view] = await squadsOf(viewer);
      return Object.fromEntries(
        view?.members.map((member) => [member.steamId, member.lastSeenAt]) ??
          [],
      );
    };
    const now = new Date(START + SEEN_INTERVAL_MS).toISOString();

    expect(await lastSeenBy(ALICE)).toEqual({
      [ALICE]: now,
      [BOB]: now,
      [CAROL]: null,
    });
    expect(await lastSeenBy(CAROL)).toEqual({
      [ALICE]: now,
      [BOB]: now,
      [CAROL]: now,
    });
  });
});

const rename = (
  call: ReturnType<typeof setup>["call"],
  caller: string,
  displayName: string,
) => call(caller, "PUT", "/v1/me", { displayName });

describe("display names", () => {
  it("stores the trimmed name and shows it to every member, sharing skins or not", async () => {
    const { call, createSquad, join, squadsOf } = setup();
    const { squad, invite } = await createSquad(ALICE);
    await join(BOB, invite.code);
    await join(CAROL, invite.code);
    await call(BOB, "PATCH", `/v1/squads/${squad.id}/me`, {
      sharesSkins: false,
    });

    expect((await rename(call, BOB, "  Bob the Builder  ")).status).toBe(204);
    expect((await rename(call, CAROL, "Bob the Builder")).status).toBe(204);

    const namesSeenBy = async (viewer: string) =>
      Object.fromEntries(
        (await squadsOf(viewer))[0]?.members.map((member) => [
          member.steamId,
          member.displayName,
        ]) ?? [],
      );
    const expected = {
      [ALICE]: null,
      [BOB]: "Bob the Builder",
      [CAROL]: "Bob the Builder",
    };
    expect(await namesSeenBy(ALICE)).toEqual(expected);
    expect(await namesSeenBy(CAROL)).toEqual(expected);

    const joined = await join(ALICE, invite.code);
    expect(
      squadSchema
        .parse(await joined.json())
        .members.find((member) => member.steamId === BOB)?.displayName,
    ).toBe("Bob the Builder");
  });

  it("rejects blank, missing and over-long names", async () => {
    const { app, call } = setup();
    expect((await rename(call, ALICE, "   ")).status).toBe(400);
    expect((await rename(call, ALICE, "x".repeat(33))).status).toBe(400);
    expect((await rename(call, ALICE, "x".repeat(32))).status).toBe(204);
    const missing = await app.request("/v1/me", {
      method: "PUT",
      headers: { "content-type": "application/json", "x-steam-id": ALICE },
      body: "{}",
    });
    expect(missing.status).toBe(400);
  });

  it("applies the admission rules of every other route", async () => {
    const { call, createSquad, join } = setup();
    expect((await rename(call, UNLISTED, "Outsider")).status).toBe(403);

    const { invite } = await createSquad(ALICE);
    await join(UNLISTED, invite.code);
    expect((await rename(call, UNLISTED, "Outsider")).status).toBe(204);

    const strict = setup("strict");
    expect((await rename(strict.call, UNLISTED, "Outsider")).status).toBe(403);
    expect((await strict.app.request("/v1/me", { method: "PUT" })).status).toBe(
      401,
    );
  });

  it("throttles renames per Steam account until the window passes", async () => {
    const { advance, call } = setup();
    for (let attempt = 0; attempt < 20; attempt++) {
      expect((await rename(call, ALICE, `Name ${attempt}`)).status).toBe(204);
    }
    expect((await rename(call, ALICE, "One too many")).status).toBe(429);
    expect((await rename(call, BOB, "Unaffected")).status).toBe(204);
    expect(
      (await call(ALICE, "PUT", "/v1/me", { discoverable: false })).status,
    ).toBe(204);
    expect(await ownProfileOf(call, ALICE)).toStrictEqual({
      discoverable: false,
    });

    advance(10 * 60 * 1000);
    expect((await rename(call, ALICE, "Back")).status).toBe(204);
  });
});

const profileOf = async (
  squadsOf: ReturnType<typeof setup>["squadsOf"],
  viewer: string,
  member: string,
) => {
  const found = (await squadsOf(viewer))[0]?.members.find(
    (candidate) => candidate.steamId === member,
  );
  return { displayName: found?.displayName, mains: found?.mains };
};

const update = (
  call: ReturnType<typeof setup>["call"],
  caller: string,
  input: UpdateProfileInput,
) => call(caller, "PUT", "/v1/me", input);

describe("mains", () => {
  it("updates only the fields sent", async () => {
    const { call, createSquad, join, squadsOf } = setup();
    const { invite } = await createSquad(ALICE);
    await join(BOB, invite.code);
    const profile = () => profileOf(squadsOf, ALICE, BOB);

    expect(await profile()).toEqual({ displayName: null, mains: null });

    expect((await update(call, BOB, { displayName: "Bob" })).status).toBe(204);
    expect(await profile()).toEqual({ displayName: "Bob", mains: null });

    expect(
      (await update(call, BOB, { mains: ["haze", "abrams"] })).status,
    ).toBe(204);
    expect(await profile()).toEqual({
      displayName: "Bob",
      mains: ["haze", "abrams"],
    });

    expect((await update(call, BOB, { displayName: "Robert" })).status).toBe(
      204,
    );
    expect(await profile()).toEqual({
      displayName: "Robert",
      mains: ["haze", "abrams"],
    });

    expect(
      (await update(call, BOB, { displayName: "Bobby", mains: ["lash"] }))
        .status,
    ).toBe(204);
    expect(await profile()).toEqual({ displayName: "Bobby", mains: ["lash"] });
  });

  it("trims and dedupes keeping the first occurrence, and an empty list clears them", async () => {
    const { call, createSquad, join, squadsOf } = setup();
    const { invite } = await createSquad(ALICE);
    await join(BOB, invite.code);

    await update(call, BOB, { mains: ["haze", " abrams ", "haze", "abrams"] });
    expect((await profileOf(squadsOf, ALICE, BOB)).mains).toEqual([
      "haze",
      "abrams",
    ]);

    await update(call, BOB, { displayName: "Bob", mains: [] });
    expect(await profileOf(squadsOf, ALICE, BOB)).toEqual({
      displayName: "Bob",
      mains: null,
    });
  });

  it("rejects more than 12 heroes, blank keys and a request with neither field", async () => {
    const { call, createSquad, join, squadsOf } = setup();
    const { invite } = await createSquad(ALICE);
    await join(BOB, invite.code);
    await update(call, BOB, { mains: ["haze"] });

    const twelve = Array.from({ length: 12 }, (_, index) => `hero_${index}`);
    expect(
      (await update(call, BOB, { mains: [...twelve, "extra"] })).status,
    ).toBe(400);
    expect((await update(call, BOB, { mains: [" "] })).status).toBe(400);
    expect((await update(call, BOB, {})).status).toBe(400);
    expect((await profileOf(squadsOf, ALICE, BOB)).mains).toEqual(["haze"]);

    expect((await update(call, BOB, { mains: twelve })).status).toBe(204);
    expect((await profileOf(squadsOf, ALICE, BOB)).mains).toEqual(twelve);
  });

  it("shows mains to every member, sharing skins or not, and on join", async () => {
    const { call, createSquad, join, squadsOf } = setup();
    const { squad, invite } = await createSquad(ALICE);
    await join(BOB, invite.code);
    await join(CAROL, invite.code);
    await call(BOB, "PATCH", `/v1/squads/${squad.id}/me`, {
      sharesSkins: false,
    });
    await update(call, BOB, { mains: ["haze"] });

    expect((await profileOf(squadsOf, ALICE, BOB)).mains).toEqual(["haze"]);
    expect((await profileOf(squadsOf, CAROL, BOB)).mains).toEqual(["haze"]);

    const joined = await join(ALICE, invite.code);
    expect(
      squadSchema
        .parse(await joined.json())
        .members.find((member) => member.steamId === BOB)?.mains,
    ).toEqual(["haze"]);
  });

  it("reads malformed stored mains as null", async () => {
    const { db, call, createSquad, join, squadsOf } = setup();
    const { invite } = await createSquad(ALICE);
    await join(BOB, invite.code);
    await update(call, BOB, { displayName: "Bob" });

    const tooMany = JSON.stringify(Array.from({ length: 13 }, () => "haze"));
    for (const stored of ["not json", '{"a":1}', "[1]", '[""]', tooMany]) {
      db.run("UPDATE users SET mains = ? WHERE steam_id = ?", [stored, BOB]);
      expect(await profileOf(squadsOf, ALICE, BOB)).toEqual({
        displayName: "Bob",
        mains: null,
      });
    }
  });
});

describe("main priorities", () => {
  const priorityScene = async () => {
    const scene = setup();
    const { invite } = await scene.createSquad(ALICE);
    await scene.join(BOB, invite.code);
    const priorities = async () =>
      (await scene.squadsOf(ALICE))[0]?.members.find(
        (member) => member.steamId === BOB,
      )?.mainPriorities;
    return { ...scene, invite, priorities };
  };

  it("sets mains and priorities in one request, then priorities alone", async () => {
    const { call, priorities } = await priorityScene();
    expect(await priorities()).toBeNull();

    expect(
      (
        await update(call, BOB, {
          mains: ["haze", "abrams"],
          mainPriorities: { haze: "top" },
        })
      ).status,
    ).toBe(204);
    expect(await priorities()).toEqual({ haze: "top" });

    await update(call, BOB, { mainPriorities: { abrams: "high" } });
    expect(await priorities()).toEqual({ abrams: "high" });

    await update(call, BOB, { displayName: "Bob" });
    expect(await priorities()).toEqual({ abrams: "high" });
  });

  it("drops priorities of heroes that are not mains", async () => {
    const { call, priorities } = await priorityScene();
    await update(call, BOB, { mains: ["haze"] });

    await update(call, BOB, { mainPriorities: { haze: "top", lash: "high" } });
    expect(await priorities()).toEqual({ haze: "top" });

    await update(call, BOB, {
      mains: ["abrams"],
      mainPriorities: { haze: "top", abrams: "high" },
    });
    expect(await priorities()).toEqual({ abrams: "high" });

    await update(call, BOB, { mains: [] });
    await update(call, BOB, { mainPriorities: { abrams: "top" } });
    expect(await priorities()).toBeNull();
  });

  it("re-filters the stored priorities when mains change alone", async () => {
    const { call, priorities } = await priorityScene();
    await update(call, BOB, {
      mains: ["haze", "abrams"],
      mainPriorities: { haze: "top", abrams: "high" },
    });

    await update(call, BOB, { mains: ["abrams", "lash"] });
    expect(await priorities()).toEqual({ abrams: "high" });

    await update(call, BOB, { mains: [] });
    expect(await priorities()).toBeNull();
    await update(call, BOB, { mains: ["abrams"] });
    expect(await priorities()).toBeNull();
  });

  it("clears with an empty object", async () => {
    const { call, priorities } = await priorityScene();
    await update(call, BOB, {
      mains: ["haze"],
      mainPriorities: { haze: "top" },
    });

    expect((await update(call, BOB, { mainPriorities: {} })).status).toBe(204);
    expect(await priorities()).toBeNull();
  });

  it("rejects more than 12 priorities, an unknown tier and an empty request", async () => {
    const { app, call, priorities } = await priorityScene();
    const thirteen: Record<string, "high" | "top"> = {};
    for (let index = 0; index < 13; index++) thirteen[`hero_${index}`] = "high";
    await update(call, BOB, {
      mains: ["haze"],
      mainPriorities: { haze: "top" },
    });

    expect((await update(call, BOB, { mainPriorities: thirteen })).status).toBe(
      400,
    );
    const unknownTier = await app.request("/v1/me", {
      method: "PUT",
      headers: { "content-type": "application/json", "x-steam-id": BOB },
      body: JSON.stringify({ mainPriorities: { haze: "low" } }),
    });
    expect(unknownTier.status).toBe(400);
    expect((await update(call, BOB, {})).status).toBe(400);
    expect(await priorities()).toEqual({ haze: "top" });
  });

  it("shows priorities to every member, sharing skins or not, and on join", async () => {
    const { call, createSquad, join, squadsOf } = setup();
    const { squad, invite } = await createSquad(ALICE);
    await join(BOB, invite.code);
    await join(CAROL, invite.code);
    await call(BOB, "PATCH", `/v1/squads/${squad.id}/me`, {
      sharesSkins: false,
    });
    await update(call, BOB, {
      mains: ["haze"],
      mainPriorities: { haze: "top" },
    });

    for (const viewer of [ALICE, CAROL]) {
      expect(
        (await squadsOf(viewer))[0]?.members.find(
          (member) => member.steamId === BOB,
        )?.mainPriorities,
      ).toEqual({ haze: "top" });
    }
    const joined = await join(ALICE, invite.code);
    expect(
      squadSchema
        .parse(await joined.json())
        .members.find((member) => member.steamId === BOB)?.mainPriorities,
    ).toEqual({ haze: "top" });
  });

  it("reads malformed stored priorities as null and ignores heroes outside the mains", async () => {
    const { db, call, priorities } = await priorityScene();
    await update(call, BOB, { mains: ["haze"] });

    const tooMany = JSON.stringify(
      Object.fromEntries(
        Array.from({ length: 13 }, (_, index) => [`hero_${index}`, "high"]),
      ),
    );
    for (const stored of [
      "not json",
      "[1]",
      '{"haze":"low"}',
      '{"haze":1}',
      '{"lash":"top"}',
      "{}",
      tooMany,
    ]) {
      db.run("UPDATE users SET main_priorities = ? WHERE steam_id = ?", [
        stored,
        BOB,
      ]);
      expect(await priorities()).toBeNull();
    }

    db.run("UPDATE users SET main_priorities = ? WHERE steam_id = ?", [
      '{"haze":"top","lash":"high"}',
      BOB,
    ]);
    expect(await priorities()).toEqual({ haze: "top" });
  });
});

const reportInGame = (
  call: ReturnType<typeof setup>["call"],
  caller: string,
  inGame: boolean,
  activity?: GameActivity | null,
) => call(caller, "PUT", "/v1/me/status", { inGame, activity });

const inGameSeenBy = async (
  squadsOf: ReturnType<typeof setup>["squadsOf"],
  viewer: string,
) =>
  Object.fromEntries(
    (await squadsOf(viewer))[0]?.members.map((member) => [
      member.steamId,
      member.inGame,
    ]) ?? [],
  );

const activitySeenBy = async (
  squadsOf: ReturnType<typeof setup>["squadsOf"],
  viewer: string,
) =>
  Object.fromEntries(
    (await squadsOf(viewer))[0]?.members.map((member) => [
      member.steamId,
      member.activity,
    ]) ?? [],
  );

describe("in-game status", () => {
  const TTL_MS = 3 * 60 * 1000;
  const SEEN_INTERVAL_MS = 30_000;

  it("stores the report and clears it, reading false before any report", async () => {
    const { db, call, createSquad, join, squadsOf } = setup();
    const { invite } = await createSquad(ALICE);
    await join(BOB, invite.code);
    const stored = () =>
      db
        .query<{ in_game_at: number | null }, [string]>(
          "SELECT in_game_at FROM users WHERE steam_id = ?",
        )
        .get(BOB)?.in_game_at;

    expect(await inGameSeenBy(squadsOf, ALICE)).toEqual({
      [ALICE]: false,
      [BOB]: false,
    });
    expect((await reportInGame(call, BOB, true)).status).toBe(204);
    expect(stored()).toBe(START);
    expect(await inGameSeenBy(squadsOf, ALICE)).toEqual({
      [ALICE]: false,
      [BOB]: true,
    });

    expect((await reportInGame(call, BOB, false)).status).toBe(204);
    expect(stored()).toBeNull();
    expect((await inGameSeenBy(squadsOf, ALICE))[BOB]).toBe(false);
  });

  it("expires after three minutes without a new report", async () => {
    const { advance, call, createSquad, join, squadsOf } = setup();
    const { invite } = await createSquad(ALICE);
    await join(BOB, invite.code);
    await reportInGame(call, BOB, true);

    advance(TTL_MS);
    expect((await inGameSeenBy(squadsOf, ALICE))[BOB]).toBe(true);
    advance(1);
    expect((await inGameSeenBy(squadsOf, ALICE))[BOB]).toBe(false);
  });

  it("expires when the member was last seen more than three minutes ago", async () => {
    const { advance, call, createSquad, join, squadsOf } = setup();
    const { invite } = await createSquad(ALICE);
    await join(BOB, invite.code);
    advance(SEEN_INTERVAL_MS - 1);
    await reportInGame(call, BOB, true);

    advance(TTL_MS - SEEN_INTERVAL_MS + 1);
    expect((await inGameSeenBy(squadsOf, ALICE))[BOB]).toBe(true);
    advance(1);
    expect((await inGameSeenBy(squadsOf, ALICE))[BOB]).toBe(false);
  });

  it("hides the status of members who do not share skins, but not from themselves", async () => {
    const { call, createSquad, join, squadsOf } = setup();
    const { squad, invite } = await createSquad(ALICE);
    await join(BOB, invite.code);
    await join(CAROL, invite.code);
    await call(CAROL, "PATCH", `/v1/squads/${squad.id}/me`, {
      sharesSkins: false,
    });
    await reportInGame(call, BOB, true);
    await reportInGame(call, CAROL, true);

    expect(await inGameSeenBy(squadsOf, ALICE)).toEqual({
      [ALICE]: false,
      [BOB]: true,
      [CAROL]: null,
    });
    expect(await inGameSeenBy(squadsOf, CAROL)).toEqual({
      [ALICE]: false,
      [BOB]: true,
      [CAROL]: true,
    });
  });

  it("is returned by the join and create responses too", async () => {
    const { call, createSquad, join } = setup();
    const { squad, invite } = await createSquad(ALICE);
    expect(squad.members.map((member) => member.inGame)).toEqual([false]);
    await reportInGame(call, ALICE, true);

    const joined = await join(BOB, invite.code);
    expect(
      squadSchema
        .parse(await joined.json())
        .members.map((member) => [member.steamId, member.inGame]),
    ).toEqual([
      [ALICE, true],
      [BOB, false],
    ]);
  });

  it("rejects a missing or non-boolean value", async () => {
    const { app } = setup();
    const send = (body: string) =>
      app.request("/v1/me/status", {
        method: "PUT",
        headers: { "content-type": "application/json", "x-steam-id": ALICE },
        body,
      });
    expect((await send("{}")).status).toBe(400);
    expect((await send('{"inGame":"yes"}')).status).toBe(400);
  });

  it("applies the admission rules of every other route", async () => {
    const { call, createSquad, join } = setup();
    expect((await reportInGame(call, UNLISTED, true)).status).toBe(403);

    const { invite } = await createSquad(ALICE);
    await join(UNLISTED, invite.code);
    expect((await reportInGame(call, UNLISTED, true)).status).toBe(204);

    const strict = setup("strict");
    expect((await reportInGame(strict.call, UNLISTED, true)).status).toBe(403);
    expect(
      (await strict.app.request("/v1/me/status", { method: "PUT" })).status,
    ).toBe(401);
  });

  it("throttles reports per Steam account until the window passes", async () => {
    const { advance, call } = setup();
    for (let attempt = 0; attempt < 12; attempt++) {
      expect((await reportInGame(call, ALICE, true)).status).toBe(204);
    }
    expect((await reportInGame(call, ALICE, true)).status).toBe(429);
    expect((await reportInGame(call, BOB, true)).status).toBe(204);

    advance(60 * 1000);
    expect((await reportInGame(call, ALICE, false)).status).toBe(204);
  });

  describe("activity", () => {
    const inMatch: GameActivity = { phase: "match", heroKey: "hero_haze" };
    const storedActivity = (db: Database) =>
      db
        .query<{ activity: string | null }, [string]>(
          "SELECT activity FROM users WHERE steam_id = ?",
        )
        .get(BOB)?.activity;

    it("is null without a report or without activity, and follows the latest report", async () => {
      const { db, call, createSquad, join, squadsOf } = setup();
      const { invite } = await createSquad(ALICE);
      await join(BOB, invite.code);

      expect((await activitySeenBy(squadsOf, ALICE))[BOB]).toBeNull();
      expect((await reportInGame(call, BOB, true)).status).toBe(204);
      expect(storedActivity(db)).toBeNull();
      expect((await activitySeenBy(squadsOf, ALICE))[BOB]).toBeNull();

      expect((await reportInGame(call, BOB, true, inMatch)).status).toBe(204);
      expect(await activitySeenBy(squadsOf, ALICE)).toEqual({
        [ALICE]: null,
        [BOB]: inMatch,
      });

      await reportInGame(call, BOB, true, { phase: "menu" });
      expect((await activitySeenBy(squadsOf, ALICE))[BOB]).toEqual({
        phase: "menu",
      });
      await reportInGame(call, BOB, true, null);
      expect(storedActivity(db)).toBeNull();
      expect((await activitySeenBy(squadsOf, ALICE))[BOB]).toBeNull();
    });

    it("clears activity together with the in-game flag", async () => {
      const { db, call, createSquad, join, squadsOf } = setup();
      const { invite } = await createSquad(ALICE);
      await join(BOB, invite.code);
      await reportInGame(call, BOB, true, inMatch);

      expect((await reportInGame(call, BOB, false, inMatch)).status).toBe(204);
      expect(storedActivity(db)).toBeNull();
      expect((await inGameSeenBy(squadsOf, ALICE))[BOB]).toBe(false);
      expect((await activitySeenBy(squadsOf, ALICE))[BOB]).toBeNull();
    });

    it("expires together with the in-game flag", async () => {
      const { advance, call, createSquad, join, squadsOf } = setup();
      const { invite } = await createSquad(ALICE);
      await join(BOB, invite.code);
      await reportInGame(call, BOB, true, inMatch);

      advance(TTL_MS);
      expect((await activitySeenBy(squadsOf, ALICE))[BOB]).toEqual(inMatch);
      advance(1);
      expect((await inGameSeenBy(squadsOf, ALICE))[BOB]).toBe(false);
      expect((await activitySeenBy(squadsOf, ALICE))[BOB]).toBeNull();
    });

    it("hides the activity of members who do not share skins, but not from themselves", async () => {
      const { call, createSquad, join, squadsOf } = setup();
      const { squad, invite } = await createSquad(ALICE);
      await join(BOB, invite.code);
      await join(CAROL, invite.code);
      await call(CAROL, "PATCH", `/v1/squads/${squad.id}/me`, {
        sharesSkins: false,
      });
      await reportInGame(call, BOB, true, inMatch);
      await reportInGame(call, CAROL, true, inMatch);

      expect(await activitySeenBy(squadsOf, ALICE)).toEqual({
        [ALICE]: null,
        [BOB]: inMatch,
        [CAROL]: null,
      });
      expect((await activitySeenBy(squadsOf, CAROL))[CAROL]).toEqual(inMatch);
    });

    it("rejects an unknown phase and reads malformed stored activity as null", async () => {
      const { app, db, call, createSquad, join, squadsOf } = setup();
      const { invite } = await createSquad(ALICE);
      await join(BOB, invite.code);

      const invalid = await app.request("/v1/me/status", {
        method: "PUT",
        headers: { "content-type": "application/json", "x-steam-id": BOB },
        body: JSON.stringify({ inGame: true, activity: { phase: "lobby" } }),
      });
      expect(invalid.status).toBe(400);

      await reportInGame(call, BOB, true);
      for (const stored of ["not json", '{"phase":"lobby"}', "[]", "null"]) {
        db.run("UPDATE users SET activity = ? WHERE steam_id = ?", [
          stored,
          BOB,
        ]);
        expect((await inGameSeenBy(squadsOf, ALICE))[BOB]).toBe(true);
        expect((await activitySeenBy(squadsOf, ALICE))[BOB]).toBeNull();
      }
    });
  });
});

describe("invite links", () => {
  it("returns a join link next to the code for first and later invites", async () => {
    const { call, createSquad } = setup();
    const { squad, invite } = await createSquad(ALICE);
    const later = squadInviteSchema.parse(
      await (
        await call(ALICE, "POST", `/v1/squads/${squad.id}/invites`, {
          expiresInHours: 1,
          maxUses: 1,
        })
      ).json(),
    );

    expect(invite.link).toBe(`https://sync.example.com/join/${invite.code}`);
    expect(later.link).toBe(`https://sync.example.com/join/${later.code}`);
  });
});

const invitationsOf = async (
  squadsOf: ReturnType<typeof setup>["squadsOf"],
  owner: string,
) => (await squadsOf(owner))[0]?.invitations;

const answerOf = async (res: Response) => ({
  status: res.status,
  headers: [...res.headers],
  body: await res.text(),
});

const invitationExpiry = (sentAt: number) =>
  new Date(sentAt + FRIEND_INVITATION_EXPIRY_HOURS * HOUR_MS).toISOString();

const insertStaleInvitation = (
  db: Database,
  squadId: string,
  invitee: string,
  inviter: string,
) =>
  db.run(
    "INSERT INTO squad_friend_invitations (squad_id, invitee_steam_id, inviter_steam_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
    [squadId, invitee, inviter, START + HOUR_MS, START],
  );

describe("friend invitations", () => {
  it("answers the same for an account the server knows and one it has never seen", async () => {
    const { call, createSquad, inviteFriends, revokeInvitation } = setup();
    const { squad } = await createSquad(ALICE);
    await call(BOB, "GET", "/v1/squads");
    const unknown = steamId(77);

    const invites = [
      await answerOf(await inviteFriends(ALICE, squad.id, [BOB])),
      await answerOf(await inviteFriends(ALICE, squad.id, [unknown])),
    ];
    expect(invites[0]?.status).toBe(204);
    expect(invites[1]).toEqual(invites[0]);

    const revokes = [
      await answerOf(await revokeInvitation(ALICE, squad.id, BOB)),
      await answerOf(await revokeInvitation(ALICE, squad.id, unknown)),
    ];
    expect(revokes[0]?.status).toBe(204);
    expect(revokes[1]).toEqual(revokes[0]);
  });

  it("lets an unlisted account without a squad list, decline and accept invitations in closed mode, and nothing else", async () => {
    const {
      advance,
      call,
      createSquad,
      inviteFriends,
      incoming,
      accept,
      decline,
    } = setup();
    const first = await createSquad(ALICE);
    const second = await createSquad(BOB);
    await call(ALICE, "PUT", "/v1/me", { displayName: "Alice" });
    await inviteFriends(ALICE, first.squad.id, [UNLISTED]);
    advance(1);
    await inviteFriends(BOB, second.squad.id, [UNLISTED]);

    expect((await call(UNLISTED, "GET", "/v1/squads")).status).toBe(403);
    expect((await call(UNLISTED, "GET", "/v1/invitationsX")).status).toBe(403);
    expect((await call(UNLISTED, "POST", "/v1/invitations")).status).toBe(403);
    expect(await incoming(UNLISTED)).toEqual([
      {
        squadId: first.squad.id,
        squadName: "Squad",
        inviterSteamId: ALICE,
        inviterDisplayName: "Alice",
        memberCount: 1,
        expiresAt: invitationExpiry(START),
      },
      {
        squadId: second.squad.id,
        squadName: "Squad",
        inviterSteamId: BOB,
        inviterDisplayName: null,
        memberCount: 1,
        expiresAt: invitationExpiry(START + 1),
      },
    ]);

    expect((await decline(UNLISTED, second.squad.id)).status).toBe(204);
    const accepted = await accept(UNLISTED, first.squad.id);
    expect(accepted.status).toBe(200);
    expect(
      squadSchema
        .parse(await accepted.json())
        .members.map((member) => member.steamId),
    ).toEqual([ALICE, UNLISTED]);
    expect((await call(UNLISTED, "GET", "/v1/squads")).status).toBe(200);
    expect(await incoming(UNLISTED)).toEqual([]);
  });

  it("stores an invitation for an account refused in strict mode, which cannot read it", async () => {
    const { call, createSquad, inviteFriends } = setup("strict");
    const { squad } = await createSquad(ALICE);
    expect((await inviteFriends(ALICE, squad.id, [UNLISTED])).status).toBe(204);
    expect((await call(UNLISTED, "GET", "/v1/invitations")).status).toBe(403);
  });

  it("skips the owner and members, and ignores repeated ids", async () => {
    const { createSquad, join, inviteFriends, squadsOf } = setup();
    const { squad, invite } = await createSquad(ALICE);
    await join(BOB, invite.code);

    await inviteFriends(ALICE, squad.id, [ALICE, BOB, CAROL, CAROL]);
    expect(await invitationsOf(squadsOf, ALICE)).toEqual([
      { steamId: CAROL, expiresAt: invitationExpiry(START) },
    ]);
  });

  it("shows the owner a declined invitation exactly as one not answered yet", async () => {
    const scene = setup();
    const { advance, inviteFriends, revokeInvitation, incoming, squadsOf } =
      scene;
    const { squad } = await scene.createSquad(ALICE);
    await inviteFriends(ALICE, squad.id, [BOB, CAROL]);
    const pending = await invitationsOf(squadsOf, ALICE);
    expect(pending).toEqual([
      { steamId: BOB, expiresAt: invitationExpiry(START) },
      { steamId: CAROL, expiresAt: invitationExpiry(START) },
    ]);

    expect((await scene.decline(BOB, squad.id)).status).toBe(204);
    expect(await incoming(BOB)).toEqual([]);
    expect(await incoming(CAROL)).toHaveLength(1);
    expect(await invitationsOf(squadsOf, ALICE)).toEqual(pending);

    advance(HOUR_MS);
    await inviteFriends(ALICE, squad.id, [CAROL, BOB]);
    expect(await invitationsOf(squadsOf, ALICE)).toEqual(pending);
    expect(await incoming(BOB)).toEqual([]);

    advance(HOUR_MS);
    await revokeInvitation(ALICE, squad.id, BOB);
    await revokeInvitation(ALICE, squad.id, CAROL);
    expect(await invitationsOf(squadsOf, ALICE)).toEqual([]);
    expect(await incoming(CAROL)).toEqual([]);

    advance(HOUR_MS);
    await inviteFriends(ALICE, squad.id, [CAROL, BOB]);
    const resent = invitationExpiry(START + 3 * HOUR_MS);
    expect(await invitationsOf(squadsOf, ALICE)).toEqual([
      { steamId: BOB, expiresAt: resent },
      { steamId: CAROL, expiresAt: resent },
    ]);
    expect(await incoming(BOB)).toEqual([]);
    expect(
      (await incoming(CAROL)).map((invitation) => invitation.expiresAt),
    ).toEqual([resent]);
  });

  it("purges invitations once they expire", async () => {
    const scene = setup();
    const { squad } = await scene.createSquad(ALICE);
    await scene.inviteFriends(ALICE, squad.id, [BOB]);

    scene.advance(FRIEND_INVITATION_EXPIRY_HOURS * HOUR_MS);
    expect(await scene.incoming(BOB)).toEqual([]);
    expect(await invitationsOf(scene.squadsOf, ALICE)).toEqual([]);
    expect(countRows(scene.db, "squad_friend_invitations")).toBe(0);
  });

  it("hides an expired invitation the purge could not delete", async () => {
    const scene = setup();
    const { squad } = await scene.createSquad(ALICE);
    await scene.inviteFriends(ALICE, squad.id, [BOB]);

    scene.advance(FRIEND_INVITATION_EXPIRY_HOURS * HOUR_MS);
    scene.db.run("PRAGMA query_only = ON");
    expect(await scene.incoming(BOB)).toEqual([]);
    expect(await invitationsOf(scene.squadsOf, ALICE)).toEqual([]);
    const accepted = await scene.accept(BOB, squad.id);
    expect(accepted.status).toBe(404);
    expect(await accepted.json()).toEqual(
      expect.objectContaining({ error: expect.any(String) }),
    );
    scene.db.run("PRAGMA query_only = OFF");
    expect(countRows(scene.db, "squad_friend_invitations")).toBe(1);
  });

  it("caps the invitations the owner sees per squad", async () => {
    const { createSquad, inviteFriends, revokeInvitation } = setup();
    const { squad } = await createSquad(ALICE);
    const twenty = Array.from({ length: MAX_SQUAD_MEMBERS }, (_, invitee) =>
      steamId(300 + invitee),
    );

    expect((await inviteFriends(ALICE, squad.id, twenty)).status).toBe(204);
    expect((await inviteFriends(ALICE, squad.id, [BOB])).status).toBe(409);
    expect(
      (await inviteFriends(ALICE, squad.id, twenty.slice(0, 1))).status,
    ).toBe(204);
    await revokeInvitation(ALICE, squad.id, steamId(300));
    expect((await inviteFriends(ALICE, squad.id, [BOB])).status).toBe(204);
  });

  it("throttles invited ids per owner until the window passes", async () => {
    const { advance, createSquad, inviteFriends } = setup();
    const first = await createSquad(ALICE);
    const second = await createSquad(ALICE);
    const third = await createSquad(ALICE);
    const ids = (from: number, length: number) =>
      Array.from({ length }, (_, invitee) => steamId(from + invitee));

    expect(
      (await inviteFriends(ALICE, first.squad.id, ids(300, 20))).status,
    ).toBe(204);
    expect(
      (await inviteFriends(ALICE, second.squad.id, ids(400, 19))).status,
    ).toBe(204);
    expect(
      (await inviteFriends(ALICE, third.squad.id, [BOB, CAROL])).status,
    ).toBe(429);
    expect((await inviteFriends(ALICE, third.squad.id, [BOB])).status).toBe(
      204,
    );
    expect((await inviteFriends(ALICE, third.squad.id, [CAROL])).status).toBe(
      429,
    );

    advance(HOUR_MS);
    expect((await inviteFriends(ALICE, third.squad.id, [CAROL])).status).toBe(
      204,
    );
  });

  it("lists at most fifty incoming invitations, oldest first", async () => {
    const { createSquad, db, incoming } = setup();
    await createSquad(ALICE);
    for (let squad = 0; squad < 51; squad++) {
      const squadId = `flood-${String(squad).padStart(2, "0")}`;
      db.run(
        "INSERT INTO squads (id, name, owner_steam_id, expires_at, created_at) VALUES (?, 'Flood', ?, NULL, ?)",
        [squadId, ALICE, START],
      );
      db.run(
        "INSERT INTO squad_friend_invitations (squad_id, invitee_steam_id, inviter_steam_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
        [squadId, BOB, ALICE, START + HOUR_MS, START + squad],
      );
    }
    const listed = await incoming(BOB);
    expect(listed).toHaveLength(50);
    expect(listed[0]?.squadId).toBe("flood-00");
  });

  it("applies the squad size and squads-per-account caps on accept, keeping the invitation", async () => {
    const { createSquad, join, inviteFriends, incoming, accept } = setup();
    const full = await createSquad(ALICE);
    await inviteFriends(ALICE, full.squad.id, [BOB]);
    for (let member = 1; member < MAX_SQUAD_MEMBERS; member++) {
      await join(steamId(100 + member), full.invite.code);
    }
    expect((await accept(BOB, full.squad.id)).status).toBe(409);
    expect(await incoming(BOB)).toHaveLength(1);

    const open = await createSquad(ALICE);
    await inviteFriends(ALICE, open.squad.id, [CAROL]);
    for (let squad = 0; squad < MAX_SQUADS_PER_USER; squad++) {
      await createSquad(CAROL);
    }
    expect((await accept(CAROL, open.squad.id)).status).toBe(409);
  });

  it("keeps the owner routes to the owner", async () => {
    const { createSquad, join, inviteFriends, revokeInvitation } = setup();
    const { squad, invite } = await createSquad(ALICE);
    await join(BOB, invite.code);
    await inviteFriends(ALICE, squad.id, [UNLISTED]);

    expect((await inviteFriends(BOB, squad.id, [CAROL])).status).toBe(403);
    expect((await revokeInvitation(BOB, squad.id, UNLISTED)).status).toBe(403);
    expect((await inviteFriends(CAROL, squad.id, [UNLISTED])).status).toBe(404);
    expect((await revokeInvitation(CAROL, squad.id, UNLISTED)).status).toBe(
      404,
    );
  });

  it("lists invitations in the squad only for its owner", async () => {
    const { createSquad, join, squadsOf } = setup();
    const { squad, invite } = await createSquad(ALICE);
    expect(squad.invitations).toEqual([]);
    const joined = await join(BOB, invite.code);

    expect(await invitationsOf(squadsOf, ALICE)).toEqual([]);
    expect(squadSchema.parse(await joined.json())).not.toHaveProperty(
      "invitations",
    );
    expect((await squadsOf(BOB))[0]).not.toHaveProperty("invitations");
  });

  it("drops an invitation once its invitee joins by code, and accepts a stale one as already joined", async () => {
    const { createSquad, db, join, inviteFriends, incoming, accept } = setup();
    const { squad, invite } = await createSquad(ALICE);
    await inviteFriends(ALICE, squad.id, [BOB]);

    await join(BOB, invite.code);
    expect(countRows(db, "squad_friend_invitations")).toBe(0);

    insertStaleInvitation(db, squad.id, BOB, ALICE);
    expect(await incoming(BOB)).toEqual([]);
    const accepted = await accept(BOB, squad.id);
    expect(accepted.status).toBe(200);
    expect(squadSchema.parse(await accepted.json()).id).toBe(squad.id);
    expect(countRows(db, "squad_friend_invitations")).toBe(0);
  });

  it("drops invitations sent by an owner who leaves, those to a kicked member, and all with the squad", async () => {
    const { call, createSquad, db, join, inviteFriends, incoming, squadsOf } =
      setup();
    const { squad, invite } = await createSquad(ALICE);
    await join(BOB, invite.code);
    await inviteFriends(ALICE, squad.id, [CAROL]);

    await call(ALICE, "POST", `/v1/squads/${squad.id}/leave`);
    expect(await incoming(CAROL)).toEqual([]);
    expect(await invitationsOf(squadsOf, BOB)).toEqual([]);

    await join(CAROL, invite.code);
    insertStaleInvitation(db, squad.id, CAROL, BOB);
    await call(BOB, "DELETE", `/v1/squads/${squad.id}/members/${CAROL}`);
    expect(countRows(db, "squad_friend_invitations")).toBe(0);

    await inviteFriends(BOB, squad.id, [CAROL]);
    expect(countRows(db, "squad_friend_invitations")).toBe(1);
    await call(BOB, "DELETE", `/v1/squads/${squad.id}`);
    expect(countRows(db, "squad_friend_invitations")).toBe(0);
  });
});

const lookUp = (
  call: ReturnType<typeof setup>["call"],
  caller: string,
  steamIds: string[],
) => call(caller, "POST", "/v1/users/lookup", { steamIds });

const squadUsersOf = async (res: Response) => {
  expect(res.status).toBe(200);
  return lookupUsersResponseSchema.parse(await res.json()).squadUsers;
};

const ownProfileOf = async (
  call: ReturnType<typeof setup>["call"],
  caller: string,
) => {
  const res = await call(caller, "GET", "/v1/me");
  expect(res.status).toBe(200);
  return res.json();
};

describe("discoverable", () => {
  it("starts off, and a request with only discoverable switches it without touching the name", async () => {
    const { call, createSquad, squadsOf } = setup();
    await createSquad(ALICE);
    expect(await ownProfileOf(call, ALICE)).toStrictEqual({
      discoverable: false,
    });
    await call(ALICE, "PUT", "/v1/me", { displayName: "Alice" });

    expect(
      (await call(ALICE, "PUT", "/v1/me", { discoverable: true })).status,
    ).toBe(204);
    expect(await ownProfileOf(call, ALICE)).toStrictEqual({
      discoverable: true,
    });
    expect((await squadsOf(ALICE))[0]?.members[0]?.displayName).toBe("Alice");

    await call(ALICE, "PUT", "/v1/me", { discoverable: false });
    expect(await ownProfileOf(call, ALICE)).toStrictEqual({
      discoverable: false,
    });
  });

  it("keeps an account recorded before the opt-in default as it was", async () => {
    const { db, call } = setup();
    db.run("INSERT INTO users (steam_id, created_at) VALUES (?, 1)", [BOB]);
    expect(await ownProfileOf(call, BOB)).toStrictEqual({
      discoverable: true,
    });
  });

  it("rejects a value that is not a boolean", async () => {
    const { app } = setup();
    const res = await app.request("/v1/me", {
      method: "PUT",
      headers: { "content-type": "application/json", "x-steam-id": ALICE },
      body: JSON.stringify({ discoverable: 1 }),
    });
    expect(res.status).toBe(400);
  });

  it("stays out of every squad response", async () => {
    const { call, createSquad, join } = setup();
    const { invite } = await createSquad(ALICE);
    await join(BOB, invite.code);
    const listed = await call(BOB, "GET", "/v1/squads");
    expect(await listed.text()).not.toContain("discoverable");
  });
});

describe("squad user lookup", () => {
  const ids = (from: number, length: number) =>
    Array.from({ length }, (_, index) => steamId(from + index));

  it("returns accounts that let friends see them, never the caller, once each in the order asked", async () => {
    const { call } = setup();
    for (const caller of [ALICE, BOB]) {
      await call(caller, "PUT", "/v1/me", { discoverable: true });
    }
    await call(CAROL, "GET", "/v1/squads");
    const unknown = steamId(77);

    expect(
      await squadUsersOf(
        await lookUp(call, ALICE, [unknown, CAROL, BOB, ALICE, BOB]),
      ),
    ).toEqual([BOB]);

    await call(CAROL, "PUT", "/v1/me", { discoverable: true });
    expect(await squadUsersOf(await lookUp(call, ALICE, [CAROL, BOB]))).toEqual(
      [CAROL, BOB],
    );
  });

  it("answers the same for a hidden account and one the server has never seen", async () => {
    const { call } = setup();
    await call(CAROL, "PUT", "/v1/me", { discoverable: false });

    const hidden = await answerOf(await lookUp(call, ALICE, [CAROL]));
    const unknown = await answerOf(await lookUp(call, ALICE, [steamId(77)]));
    expect(hidden.status).toBe(200);
    expect(unknown).toEqual(hidden);
  });

  it("rejects an empty list, more than 100 ids and an id that is not a SteamID64", async () => {
    const { call } = setup();
    expect((await lookUp(call, ALICE, [])).status).toBe(400);
    expect((await lookUp(call, ALICE, ids(300, 101))).status).toBe(400);
    expect((await lookUp(call, ALICE, ["12345"])).status).toBe(400);
    expect((await lookUp(call, ALICE, ids(300, 100))).status).toBe(200);
  });

  it("throttles each account by distinct ids and by lookups until the window passes", async () => {
    const { advance, call } = setup();
    expect((await lookUp(call, ALICE, ids(300, 100))).status).toBe(200);
    expect((await lookUp(call, ALICE, ids(400, 100))).status).toBe(200);
    expect(
      (
        await lookUp(
          call,
          ALICE,
          Array.from({ length: 100 }, () => BOB),
        )
      ).status,
    ).toBe(200);
    expect((await lookUp(call, ALICE, ids(500, 100))).status).toBe(429);
    expect((await lookUp(call, ALICE, ids(500, 99))).status).toBe(200);
    expect((await lookUp(call, ALICE, [BOB])).status).toBe(429);
    expect((await lookUp(call, BOB, ids(300, 100))).status).toBe(200);

    for (let attempt = 1; attempt < 20; attempt++) {
      expect((await lookUp(call, BOB, [ALICE])).status).toBe(200);
    }
    expect((await lookUp(call, BOB, [ALICE])).status).toBe(429);

    advance(HOUR_MS);
    expect((await lookUp(call, ALICE, [BOB])).status).toBe(200);
    expect((await lookUp(call, BOB, [ALICE])).status).toBe(200);
  });

  it("throttles one address across accounts by distinct ids", async () => {
    const { app } = setup("open");
    const lookUpFrom = (caller: string, ip: string, steamIds: string[]) =>
      app.request("/v1/users/lookup", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-steam-id": caller,
          "x-client-ip": ip,
        },
        body: JSON.stringify({ steamIds }),
      });

    for (let account = 0; account < 5; account++) {
      for (let batch = 0; batch < 3; batch++) {
        expect(
          (
            await lookUpFrom(
              steamId(200 + account),
              "203.0.113.7",
              ids(1000 + batch * 100, 100),
            )
          ).status,
        ).toBe(200);
      }
    }
    expect(
      (await lookUpFrom(steamId(205), "203.0.113.7", [ALICE])).status,
    ).toBe(429);
    expect(
      (await lookUpFrom(steamId(205), "198.51.100.9", [ALICE])).status,
    ).toBe(200);
  });

  it("is refused to unlisted accounts in closed and strict mode, squad members included, and open to all in open mode", async () => {
    const closed = setup();
    expect((await lookUp(closed.call, UNLISTED, [ALICE])).status).toBe(403);
    const { invite } = await closed.createSquad(ALICE);
    await closed.join(UNLISTED, invite.code);
    await closed.call(UNLISTED, "PUT", "/v1/me", { discoverable: true });
    expect((await lookUp(closed.call, UNLISTED, [ALICE])).status).toBe(403);
    expect(
      await squadUsersOf(await lookUp(closed.call, ALICE, [UNLISTED])),
    ).toEqual([UNLISTED]);

    const strict = setup("strict");
    await strict.call(BOB, "PUT", "/v1/me", { discoverable: true });
    expect((await lookUp(strict.call, UNLISTED, [BOB])).status).toBe(403);
    expect(await squadUsersOf(await lookUp(strict.call, ALICE, [BOB]))).toEqual(
      [BOB],
    );

    const kicked = await closed.call(
      ALICE,
      "DELETE",
      `/v1/squads/${(await closed.squadsOf(ALICE))[0]?.id}/members/${UNLISTED}`,
    );
    expect(kicked.status).toBe(204);
    expect(
      await squadUsersOf(await lookUp(closed.call, ALICE, [UNLISTED])),
    ).toEqual([]);
    const outsider = steamId(98);
    await closed.call(outsider, "GET", "/v1/invitations");
    closed.db.run("UPDATE users SET discoverable = 1 WHERE steam_id = ?", [
      outsider,
    ]);
    expect(
      await squadUsersOf(await lookUp(closed.call, ALICE, [outsider])),
    ).toEqual([]);

    const open = setup("open");
    await open.call(ALICE, "PUT", "/v1/me", { discoverable: true });
    expect(
      await squadUsersOf(await lookUp(open.call, UNLISTED, [ALICE])),
    ).toEqual([ALICE]);
  });
});
