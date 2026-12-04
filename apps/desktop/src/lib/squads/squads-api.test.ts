import { beforeEach, describe, expect, mock, test } from "bun:test";
import { lookupUsersInputSchema } from "@deadlock-mods/shared";

interface SyncCall {
  command: string;
  args: {
    serverOrigin: string;
    method: string;
    route: string;
    body: unknown;
  };
}

const calls: SyncCall[] = [];
interface SyncAnswer {
  status: number;
  body: unknown;
}

let answer: SyncAnswer = { status: 200, body: null };
let queued: SyncAnswer[] = [];

const invoke = mock(async (command: string, args: SyncCall["args"]) => {
  calls.push({ command, args });
  return queued.shift() ?? answer;
});
mock.module("@tauri-apps/api/core", () => ({ invoke }));
mock.module("@tauri-apps/plugin-opener", () => ({ openUrl: async () => {} }));
mock.module("@/lib/sync/dmm-squads-backend", () => ({
  isDmmSquadsOrigin: () => false,
  dmmSquadsBackend: {},
}));
mock.module("@/lib/client", () => ({
  queryClient: { invalidateQueries: async () => {} },
}));
const warnings: string[] = [];
mock.module("@/lib/logger", () => ({
  createLogger: () => ({
    withError: () => ({ warn: (message: string) => warnings.push(message) }),
  }),
}));

const {
  classifySquadError,
  createSquad,
  createSquadsApi,
  createSquadInvite,
  joinSquad,
  kickSquadMember,
  leaveSquad,
  listSquads,
  lookupSquadUsers,
} = await import("./squads-api");

const SERVER = "https://sync.example.com";
const OWNER = "76561198000000001";
const FRIEND = "76561198000000002";

const squad = {
  id: "squad-1",
  name: "Night owls",
  ownerSteamId: OWNER,
  expiresAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  members: [
    {
      steamId: OWNER,
      sharesSkins: true,
      joinedAt: "2026-01-01T00:00:00.000Z",
      loadout: {
        revision: 3,
        updatedAt: "2026-01-02T00:00:00.000Z",
        loadout: {
          version: "1",
          heroes: [
            {
              heroKey: "Abrams",
              mods: [{ remoteId: "1", submissionType: "mod" }],
            },
          ],
        },
      },
    },
    {
      steamId: FRIEND,
      sharesSkins: false,
      joinedAt: "2026-01-01T00:00:00.000Z",
      loadout: null,
    },
  ],
};
const invite = {
  code: "a".repeat(24),
  expiresAt: "2026-01-02T00:00:00.000Z",
  maxUses: null,
};

const serverError = (code: string) => ({ error: "No", code });

const lastCall = () => calls[calls.length - 1]?.args;

const friends = Array.from({ length: 230 }, (_, index) =>
  String(76_561_198_000_000_000n + BigInt(index)),
);
const found = (...steamIds: (string | undefined)[]) => ({
  status: 200,
  body: { squadUsers: steamIds },
});
const sentBatches = () =>
  calls.map(
    ({ args }) => lookupUsersInputSchema.parse(args.body).steamIds.length,
  );

beforeEach(() => {
  calls.length = 0;
  answer = { status: 200, body: null };
  queued = [];
  warnings.length = 0;
});

describe("squads api", () => {
  test("lists squads and keeps a member's published loadout", async () => {
    answer = { status: 200, body: [squad] };
    const squads = await listSquads(SERVER);
    expect(lastCall()).toMatchObject({
      serverOrigin: SERVER,
      method: "GET",
      route: "/v1/squads",
    });
    expect(squads[0]?.members[0]?.loadout?.loadout.heroes[0]?.heroKey).toBe(
      "Abrams",
    );
    expect(squads[0]?.members[1]?.loadout).toBeNull();
  });

  test("rejects a response that is not a squad list", async () => {
    answer = { status: 200, body: [{ id: "squad-1" }] };
    await expect(listSquads(SERVER)).rejects.toThrow(
      "Invalid sync server response",
    );
  });

  test("creates a squad and returns its first invite", async () => {
    answer = { status: 201, body: { squad, invite } };
    const created = await createSquad(SERVER, {
      name: "Night owls",
      durationHours: 6,
    });
    expect(lastCall()).toMatchObject({
      method: "POST",
      route: "/v1/squads",
      body: { name: "Night owls", durationHours: 6 },
    });
    expect(created.invite.code).toBe(invite.code);
  });

  test("joins with a code", async () => {
    answer = { status: 200, body: squad };
    await joinSquad(SERVER, { code: invite.code });
    expect(lastCall()).toMatchObject({
      method: "POST",
      route: "/v1/squads/join",
      body: { code: invite.code },
    });
  });

  test("escapes ids it puts in a route", async () => {
    answer = { status: 201, body: invite };
    await createSquadInvite("https://sync.example.com", "a/b", {
      expiresInHours: 24,
      maxUses: null,
    });
    expect(lastCall()?.route).toBe("/v1/squads/a%2Fb/invites");
  });

  test("accepts the empty 204 body of the other mutations", async () => {
    answer = { status: 204, body: null };
    await leaveSquad(SERVER, "squad-1");
    expect(lastCall()).toMatchObject({
      method: "POST",
      route: "/v1/squads/squad-1/leave",
    });
    await kickSquadMember(SERVER, "squad-1", FRIEND);
    expect(lastCall()).toMatchObject({
      method: "DELETE",
      route: `/v1/squads/squad-1/members/${FRIEND}`,
    });
  });

  describe("squad user lookup", () => {
    test("sends the ids in batches of 100 and joins what they find", async () => {
      queued = [found(friends[1]), found(), found(friends[229])];
      expect(await lookupSquadUsers(SERVER, friends)).toEqual([
        friends[1],
        friends[229],
      ]);
      expect(lastCall()).toMatchObject({
        method: "POST",
        route: "/v1/users/lookup",
      });
      expect(sentBatches()).toEqual([100, 100, 30]);
    });

    test("sends no more ids than the server's hourly budget", async () => {
      const many = Array.from({ length: 350 }, (_, index) =>
        String(76_561_198_000_000_000n + BigInt(index)),
      );
      queued = [found(), found(), found(many[299])];
      expect(await lookupSquadUsers(SERVER, many)).toEqual([many[299]]);
      expect(sentBatches()).toEqual([100, 100, 100]);
      expect(warnings).toEqual([]);
    });

    test("keeps what earlier batches found once one is refused, and sends no more", async () => {
      queued = [found(friends[3]), { status: 429, body: {} }];
      expect(await lookupSquadUsers(SERVER, friends)).toEqual([friends[3]]);
      expect(sentBatches()).toEqual([100, 100]);
      expect(warnings).toHaveLength(1);
    });

    test("throws when the first batch is refused, so the last result stays cached", async () => {
      answer = { status: 429, body: {} };
      await expect(lookupSquadUsers(SERVER, friends)).rejects.toThrow();
      expect(calls).toHaveLength(1);
    });

    test("stops quietly after one request to a server without lookups", async () => {
      answer = { status: 404, body: {} };
      expect(await lookupSquadUsers(SERVER, friends)).toEqual([]);
      expect(calls).toHaveLength(1);
      expect(warnings).toEqual([]);
    });
  });

  test("turns 401 and 403 into typed errors", async () => {
    answer = {
      status: 401,
      body: { error: "Authentication required", code: "UNAUTHORIZED_ERROR" },
    };
    await expect(listSquads(SERVER)).rejects.toMatchObject({ status: 401 });
    answer = {
      status: 403,
      body: {
        error: "This server does not accept your account",
        code: "FORBIDDEN_ERROR",
      },
    };
    await expect(listSquads(SERVER)).rejects.toMatchObject({ status: 403 });
  });

  test("classifies failures for the screen", async () => {
    answer = { status: 401, body: serverError("UNAUTHORIZED_ERROR") };
    expect(classifySquadError(await listSquads(SERVER).catch((e) => e))).toBe(
      "unauthorized",
    );
    answer = { status: 403, body: serverError("FORBIDDEN_ERROR") };
    expect(classifySquadError(await listSquads(SERVER).catch((e) => e))).toBe(
      "forbidden",
    );
    answer = { status: 403, body: {} };
    expect(classifySquadError(await listSquads(SERVER).catch((e) => e))).toBe(
      "unavailable",
    );
    answer = { status: 404, body: {} };
    expect(classifySquadError(await listSquads(SERVER).catch((e) => e))).toBe(
      "notFound",
    );
    answer = { status: 502, body: {} };
    expect(classifySquadError(await listSquads(SERVER).catch((e) => e))).toBe(
      "unavailable",
    );
    expect(classifySquadError(new Error("network down"))).toBe("unavailable");
  });

  test("sends every call through the backend it is given", async () => {
    const routes: string[] = [];
    const api = createSquadsApi({
      request: async (origin, method, route, schema) => {
        routes.push(`${origin} ${method} ${route}`);
        return schema.parse(route === "/v1/squads" ? [squad] : null);
      },
    });

    expect((await api.listSquads(SERVER)).map(({ id }) => id)).toEqual([
      "squad-1",
    ]);
    await api.leaveSquad(SERVER, "squad-1");
    expect(routes).toEqual([
      `${SERVER} GET /v1/squads`,
      `${SERVER} POST /v1/squads/squad-1/leave`,
    ]);
    expect(calls).toEqual([]);
  });
});
