import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { ProviderError } from "@deadlock-mods/common";
import { z } from "zod";
import { createApp } from "./app";
import { openDatabase } from "./db/database";
import { createClientIpResolver } from "./http";
import { createTokenResolver } from "./routes/auth";

const PUBLIC_URL = "https://sync.example.com";
const STEAM_LOGIN = "https://steamcommunity.com/openid/login";
const IDENTIFIER_SELECT = "http://specs.openid.net/auth/2.0/identifier_select";
const ALICE = "76561190000000001";
const UNLISTED = "76561190000000099";
const SECRET = "s".repeat(43);
const CLIENT = "198.51.100.7, 203.0.113.10";
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const START = Date.parse("2026-01-01T00:00:00Z");

const startResponseSchema = z.object({ url: z.string() });
const tokenResponseSchema = z.object({
  token: z.string(),
  steamId: z.string(),
  expiresAt: z.string(),
});

type SteamAnswer = boolean | "unreachable";

interface RequestOptions {
  body?: Record<string, string>;
  token?: string;
  forwardedFor?: string;
  contentType?: string;
}

const challengeOf = (secret: string) =>
  createHash("sha256").update(secret).digest("hex");

/** The code in the callback page's manager link, or null when the page has none. */
const codeIn = async (res: Response) =>
  /code=([\w-]{43})&amp;/.exec(await res.text())?.[1] ?? null;

const setup = (
  publicUrl = PUBLIC_URL,
  accessMode: "strict" | "closed" = "closed",
) => {
  let time = START;
  let steamAnswer: SteamAnswer = true;
  const db = openDatabase(":memory:");
  const app = createApp({
    db,
    publicUrl,
    accessMode,
    allowedSteamIds: new Set([ALICE]),
    resolveSteamId: createTokenResolver(db, () => time),
    resolveClientIp: createClientIpResolver(true),
    verifySteamAssertion: async () => {
      if (steamAnswer === "unreachable") {
        throw new ProviderError("Steam is down");
      }
      return steamAnswer;
    },
    clock: () => time,
  });

  const request = (
    method: string,
    path: string,
    {
      body,
      token,
      forwardedFor = CLIENT,
      contentType = "application/json",
    }: RequestOptions = {},
  ) => {
    const headers = new Headers({
      "content-type": contentType,
      "x-forwarded-for": forwardedFor,
    });
    if (token !== undefined) headers.set("authorization", `Bearer ${token}`);
    return app.request(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  };

  const start = async () => {
    const res = await request("POST", "/auth/login/start", {
      body: { challenge: challengeOf(SECRET) },
    });
    expect(res.status).toBe(200);
    const url = new URL(startResponseSchema.parse(await res.json()).url);
    expect(`${url.origin}${url.pathname}`).toBe(
      `${publicUrl}/auth/steam/begin`,
    );
    return url.searchParams.get("state") ?? "";
  };

  /** The fields Steam appends to return_to after a successful sign-in. */
  const assertion = (
    state: string,
    steamId: string,
    overrides: Record<string, string> = {},
  ) => ({
    "openid.ns": "http://specs.openid.net/auth/2.0",
    "openid.mode": "id_res",
    "openid.op_endpoint": STEAM_LOGIN,
    "openid.claimed_id": `https://steamcommunity.com/openid/id/${steamId}`,
    "openid.identity": `https://steamcommunity.com/openid/id/${steamId}`,
    "openid.return_to": `${publicUrl}/auth/steam/callback?state=${state}`,
    "openid.response_nonce": `${new Date(time).toISOString().slice(0, 19)}Z1a2b3c`,
    "openid.assoc_handle": "1234567890",
    "openid.signed":
      "signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle",
    "openid.sig": "c2lnbmF0dXJl+/=",
    ...overrides,
  });

  const callback = (
    state: string,
    fields: Record<string, string>,
    forwardedFor = CLIENT,
  ) =>
    request(
      "GET",
      `/auth/steam/callback?${new URLSearchParams({ state, ...fields })}`,
      { forwardedFor },
    );

  const codeFor = async (steamId = ALICE) => {
    const state = await start();
    return (
      (await codeIn(await callback(state, assertion(state, steamId)))) ?? ""
    );
  };

  const exchange = (code: string, secret = SECRET, forwardedFor = CLIENT) =>
    request("POST", "/auth/login/exchange", {
      body: { code, secret },
      forwardedFor,
    });

  const signIn = async (steamId = ALICE) => {
    const res = await exchange(await codeFor(steamId));
    expect(res.status).toBe(200);
    return tokenResponseSchema.parse(await res.json());
  };

  const squadsStatus = async (token: string) =>
    (await request("GET", "/v1/squads", { token })).status;

  return {
    db,
    request,
    start,
    assertion,
    callback,
    codeFor,
    exchange,
    signIn,
    squadsStatus,
    advance: (ms: number) => {
      time += ms;
    },
    answerFromSteam: (answer: SteamAnswer) => {
      steamAnswer = answer;
    },
  };
};

describe("steam login in strict mode", () => {
  it("gives an unlisted account no sign-in code and still signs in a listed one", async () => {
    const { start, assertion, callback, signIn } = setup(PUBLIC_URL, "strict");
    const state = await start();
    const refused = await callback(state, assertion(state, UNLISTED));
    expect(refused.status).toBe(403);
    expect(await codeIn(refused)).toBeNull();
    expect((await signIn(ALICE)).steamId).toBe(ALICE);
  });
});

describe("steam login", () => {
  it("signs in through Steam and issues tokens, also to accounts the server does not list", async () => {
    const {
      request,
      start,
      assertion,
      callback,
      exchange,
      signIn,
      squadsStatus,
    } = setup();
    const state = await start();

    const begin = await request("GET", `/auth/steam/begin?state=${state}`);
    expect(begin.status).toBe(302);
    const steam = new URL(begin.headers.get("location") ?? "");
    expect(`${steam.origin}${steam.pathname}`).toBe(STEAM_LOGIN);
    expect(Object.fromEntries(steam.searchParams)).toEqual({
      "openid.ns": "http://specs.openid.net/auth/2.0",
      "openid.mode": "checkid_setup",
      "openid.realm": PUBLIC_URL,
      "openid.identity": IDENTIFIER_SELECT,
      "openid.claimed_id": IDENTIFIER_SELECT,
      "openid.return_to": `${PUBLIC_URL}/auth/steam/callback?state=${state}`,
    });

    const page = await callback(state, assertion(state, ALICE));
    expect(page.status).toBe(200);
    expect(page.headers.get("cache-control")).toBe("no-store");
    expect(page.headers.get("referrer-policy")).toBe("no-referrer");
    const res = await exchange((await codeIn(page)) ?? "");
    expect(res.status).toBe(200);
    const { token, steamId, expiresAt } = tokenResponseSchema.parse(
      await res.json(),
    );
    expect(steamId).toBe(ALICE);
    expect(expiresAt).toBe(new Date(START + 30 * DAY_MS).toISOString());
    expect(await squadsStatus(token)).toBe(200);
    expect(await squadsStatus("x".repeat(43))).toBe(401);

    const unlisted = await signIn(UNLISTED);
    expect(unlisted.steamId).toBe(UNLISTED);
    expect(await squadsStatus(unlisted.token)).toBe(403);
  });

  it("redeems a code once, only with the matching secret and within a minute", async () => {
    const { codeFor, exchange, advance } = setup();

    const misused = await codeFor();
    expect((await exchange(misused, "w".repeat(43))).status).toBe(401);
    expect((await exchange(misused)).status).toBe(401);

    const reused = await codeFor();
    expect((await exchange(reused)).status).toBe(200);
    expect((await exchange(reused)).status).toBe(401);

    const late = await codeFor();
    advance(MINUTE_MS);
    expect((await exchange(late)).status).toBe(401);
  });

  it("issues one code per sign-in, so a replayed callback gets none", async () => {
    const { start, assertion, callback, exchange } = setup();
    const state = await start();
    const fields = assertion(state, ALICE);
    const code = await codeIn(await callback(state, fields));

    const replay = await callback(state, fields);
    expect(replay.status).toBe(400);
    expect(await codeIn(replay)).toBeNull();
    expect((await exchange(code ?? "")).status).toBe(200);
  });

  it("rejects unknown, malformed and expired sign-ins without reflecting them", async () => {
    const { request, start, assertion, callback, advance } = setup();
    for (const state of ["u".repeat(43), '"><script>alert(1)</script>']) {
      const begin = await request(
        "GET",
        `/auth/steam/begin?${new URLSearchParams({ state })}`,
      );
      const page = await callback(state, assertion(state, ALICE));
      expect([begin.status, page.status]).toEqual([400, 400]);
      expect(await begin.text()).not.toContain("<script>");
      expect(await page.text()).not.toContain("<script>");
    }

    const state = await start();
    advance(10 * MINUTE_MS);
    expect(
      (await request("GET", `/auth/steam/begin?state=${state}`)).status,
    ).toBe(400);
    expect((await callback(state, assertion(state, ALICE))).status).toBe(400);
  });

  it("rejects assertions Steam did not issue for this sign-in and ends that sign-in", async () => {
    const { start, assertion, callback, answerFromSteam } = setup();
    const otherAccount =
      "https://steamcommunity.com/openid/id/76561190000000002";
    const forgedAccount =
      "https://steamcommunity.com.evil.example/openid/id/76561190000000001";
    const tamperings = (
      state: string,
      otherState: string,
    ): Record<string, string>[] => [
      {
        "openid.return_to": `${PUBLIC_URL}/auth/steam/callback?state=${otherState}`,
      },
      {
        "openid.return_to": `https://evil.example/auth/steam/callback?state=${state}`,
      },
      { "openid.claimed_id": forgedAccount, "openid.identity": forgedAccount },
      { "openid.identity": otherAccount },
      { "openid.op_endpoint": "https://evil.example/openid/login" },
      {
        "openid.signed":
          "signed,op_endpoint,claimed_id,identity,response_nonce",
      },
      { "openid.response_nonce": "2025-12-31T23:00:00Zstale" },
    ];

    for (let index = 0; index < 7; index++) {
      const state = await start();
      const otherState = await start();
      const overrides = tamperings(state, otherState)[index] ?? {};
      const page = await callback(state, assertion(state, ALICE, overrides));
      expect(page.status).toBe(400);
      expect(await codeIn(page)).toBeNull();
      const retry = await callback(state, assertion(state, ALICE));
      expect(retry.status).toBe(400);
      expect(await codeIn(retry)).toBeNull();
    }

    const replayed = await start();
    answerFromSteam(false);
    expect((await callback(replayed, assertion(replayed, ALICE))).status).toBe(
      400,
    );
    answerFromSteam(true);
    expect(
      await codeIn(await callback(replayed, assertion(replayed, ALICE))),
    ).not.toBeNull();

    const rejected = await start();
    answerFromSteam(false);
    for (let attempt = 0; attempt < 3; attempt++) {
      const page = await callback(rejected, assertion(rejected, ALICE));
      expect(page.status).toBe(400);
    }
    answerFromSteam(true);
    expect(
      await codeIn(await callback(rejected, assertion(rejected, ALICE))),
    ).toBeNull();

    const state = await start();
    answerFromSteam("unreachable");
    expect((await callback(state, assertion(state, ALICE))).status).toBe(502);
    answerFromSteam(true);
    const page = await callback(state, assertion(state, ALICE));
    expect(await codeIn(page)).not.toBeNull();
  });

  it("escapes the server address on the callback page and URL-encodes it in the manager link", async () => {
    const publicUrl = `https://a"b&c'd.example`;
    const { start, assertion, callback } = setup(publicUrl);
    const state = await start();
    const page = await (await callback(state, assertion(state, ALICE))).text();

    expect(page).toContain("a&quot;b&amp;c&#39;d.example");
    expect(page).not.toContain(`a"b&c'd`);
    expect(page).toMatch(
      new RegExp(
        `href="deadlock-mod-manager://sync/callback\\?code=[\\w-]{43}&amp;state=${state}&amp;server=https%3A%2F%2Fa%22b%26c%27d\\.example"`,
      ),
    );
  });
});

describe("tokens", () => {
  it("slides a token's 30-day expiry forward at most once a day", async () => {
    const { signIn, squadsStatus, advance } = setup();
    const { token } = await signIn();

    advance(29 * DAY_MS);
    expect(await squadsStatus(token)).toBe(200);
    advance(29 * DAY_MS);
    expect(await squadsStatus(token)).toBe(200);
    advance(23 * HOUR_MS);
    expect(await squadsStatus(token)).toBe(200);
    advance(29 * DAY_MS + HOUR_MS);
    expect(await squadsStatus(token)).toBe(401);
  });

  it("keeps serving reads when the database takes no writes, a token renewal included", async () => {
    const { db, signIn, squadsStatus, advance } = setup();
    const { token } = await signIn();

    advance(DAY_MS);
    db.run("PRAGMA query_only = ON");
    expect(await squadsStatus(token)).toBe(200);
  });

  it("keeps the ten newest tokens per account and revokes one on logout", async () => {
    const { signIn, squadsStatus, request } = setup();
    const tokens: string[] = [];
    for (let login = 0; login < 11; login++) {
      tokens.push((await signIn()).token);
    }

    expect(await squadsStatus(tokens[0])).toBe(401);
    expect(await squadsStatus(tokens[1])).toBe(200);

    const logout = await request("POST", "/auth/logout", { token: tokens[10] });
    expect(logout.status).toBe(204);
    expect(await squadsStatus(tokens[10])).toBe(401);
    expect(await squadsStatus(tokens[9])).toBe(200);
  });
});

describe("rate limits", () => {
  it("limits sign-in starts per client, taken from the rightmost X-Forwarded-For entry", async () => {
    const { request, signIn } = setup();
    const startFrom = (forwardedFor: string) =>
      request("POST", "/auth/login/start", {
        body: { challenge: challengeOf(SECRET) },
        forwardedFor,
      });

    for (let login = 0; login < 30; login++) {
      await signIn();
    }
    expect((await startFrom("198.51.100.99, 203.0.113.10")).status).toBe(429);
    expect((await startFrom("203.0.113.10, 203.0.113.2")).status).toBe(200);
  });

  it("caps sign-ins in progress per client, an IPv6 client being its /64", async () => {
    const { request, advance } = setup();
    const startFrom = async (address: string) =>
      (
        await request("POST", "/auth/login/start", {
          body: { challenge: challengeOf(SECRET) },
          forwardedFor: `198.51.100.7, ${address}`,
        })
      ).status;

    for (let login = 0; login < 10; login++) {
      expect(await startFrom(`2001:db8:1:2::${login}`)).toBe(200);
    }
    expect(await startFrom("2001:db8:1:2:ffff:ffff:ffff:ffff")).toBe(429);
    expect(await startFrom("2001:db8:1:3::1")).toBe(200);
    for (let login = 0; login < 11; login++) {
      expect(await startFrom(`::ffff:198.51.100.${login}`)).toBe(200);
    }

    advance(10 * MINUTE_MS);
    expect(await startFrom("2001:db8:1:2::1")).toBe(200);
  });

  it("blocks a client after repeated failed exchanges, consuming nothing", async () => {
    const { start, assertion, callback, codeFor, exchange } = setup();
    const code = await codeFor();
    const state = await start();
    const guesser = "198.51.100.7, 203.0.113.66";

    for (let attempt = 0; attempt < 10; attempt++) {
      const res = await exchange("x".repeat(43), SECRET, guesser);
      expect(res.status).toBe(401);
    }
    const blocked = await callback(state, assertion(state, ALICE), guesser);
    expect(blocked.status).toBe(429);
    expect((await exchange(code, SECRET, guesser)).status).toBe(429);

    expect((await exchange(code)).status).toBe(200);
    const page = await callback(state, assertion(state, ALICE));
    expect(await codeIn(page)).not.toBeNull();
  });

  it("counts no failed callback against the visitor's address, whatever the state", async () => {
    const { start, assertion, callback, codeFor } = setup();
    const visitor = "198.51.100.7, 203.0.113.67";
    const forgedEndpoint = {
      "openid.op_endpoint": "https://evil.example/openid/login",
    };

    for (let attempt = 0; attempt < 20; attempt++) {
      const unknown = "u".repeat(43);
      expect(
        (await callback(unknown, assertion(unknown, ALICE), visitor)).status,
      ).toBe(400);
      const minted = await start();
      expect(
        (
          await callback(
            minted,
            assertion(minted, ALICE, forgedEndpoint),
            visitor,
          )
        ).status,
      ).toBe(400);
    }

    const state = await start();
    const page = await callback(state, assertion(state, ALICE), visitor);
    expect(await codeIn(page)).not.toBeNull();
    expect(await codeFor()).not.toBe("");
  });

  it("caps sign-ins in progress per IPv6 /48", async () => {
    const { request } = setup();
    const startFrom = async (address: string) =>
      (
        await request("POST", "/auth/login/start", {
          body: { challenge: challengeOf(SECRET) },
          forwardedFor: `198.51.100.7, ${address}`,
        })
      ).status;

    for (let subnet = 0; subnet < 10; subnet++) {
      for (let login = 0; login < 10; login++) {
        expect(await startFrom(`2001:db8:1:${subnet}::${login}`)).toBe(200);
      }
    }
    expect(await startFrom("2001:db8:1:ffff::1")).toBe(429);
    expect(await startFrom("2001:db8:2::1")).toBe(200);
  });

  it("refuses a sign-in POST that is not application/json before counting it", async () => {
    const { request, signIn } = setup();
    const crossSite = (path: string) =>
      request("POST", path, {
        body: { challenge: challengeOf(SECRET) },
        contentType: "text/plain",
      });

    const refused = await crossSite("/auth/login/start");
    expect(refused.status).toBe(415);
    expect(await refused.json()).toEqual(
      expect.objectContaining({ error: expect.any(String) }),
    );
    for (let attempt = 0; attempt < 40; attempt++) {
      expect((await crossSite("/auth/login/start")).status).toBe(415);
      expect((await crossSite("/auth/login/exchange")).status).toBe(415);
    }
    expect((await signIn()).token).toBeString();
  });
});
