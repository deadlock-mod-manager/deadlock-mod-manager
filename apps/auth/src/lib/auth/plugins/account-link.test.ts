import { afterEach, expect, it, mock, spyOn } from "bun:test";
import { ACCOUNT_LINK_START_PATH } from "@deadlock-mods/shared/auth";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { oneAccountPerProvider } from "../one-account-per-provider";
import { accountLink } from "./account-link";
import { steam } from "./steam";
import { STEAM_OPENID_ENDPOINT } from "./steam-openid";

const ORIGIN = "http://localhost:3004";
const STEAM_ID = "76561198000000001";

const createAuth = () => {
  const db = {
    user: [],
    session: [],
    account: new Array<{ userId: string; providerId: string }>(),
    verification: [],
  };
  return betterAuth({
    baseURL: ORIGIN,
    secret: "test-secret-that-is-at-least-32-characters",
    database: memoryAdapter(db),
    trustedOrigins: [ORIGIN],
    emailAndPassword: { enabled: true },
    account: { accountLinking: { enabled: true, allowDifferentEmails: true } },
    socialProviders: {
      discord: { clientId: "discord-client", clientSecret: "discord-secret" },
    },
    databaseHooks: {
      account: {
        create: {
          before: oneAccountPerProvider(async (userId) =>
            db.account.filter((linked) => linked.userId === userId),
          ),
        },
      },
    },
    plugins: [steam({ steamApiKey: "test-key" }), accountLink()],
  });
};

type TestAuth = ReturnType<typeof createAuth>;

const cookiesOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");

async function signUp(auth: TestAuth, email: string) {
  const response = await auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN },
      body: JSON.stringify({ email, password: "password1234", name: email }),
    }),
  );
  const ctx = await auth.$context;
  const user = await ctx.internalAdapter.findUserByEmail(email);
  if (!user) throw new Error(`sign-up failed for ${email}`);
  return { userId: user.user.id, cookie: cookiesOf(response) };
}

const startLink = (
  auth: TestAuth,
  cookie: string,
  body: Record<string, string>,
) =>
  auth.handler(
    new Request(`${ORIGIN}${ACCOUNT_LINK_START_PATH}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, cookie },
      body: JSON.stringify(body),
    }),
  );

const mockSteamVerification = () =>
  spyOn(globalThis, "fetch").mockResolvedValue(
    new Response("ns:http://specs.openid.net/auth/2.0\nis_valid:true\n"),
  );

const returnToOf = (url: string) =>
  new URL(url).searchParams.get("openid.return_to") ?? "";

/** What Steam redirects the browser to after signing `returnTo` for `STEAM_ID`. */
const steamCallbackFor = (returnTo: string) => {
  const claimedId = `https://steamcommunity.com/openid/id/${STEAM_ID}`;
  const callback = new URL(returnTo);
  for (const [key, value] of Object.entries({
    "openid.ns": "http://specs.openid.net/auth/2.0",
    "openid.mode": "id_res",
    "openid.op_endpoint": STEAM_OPENID_ENDPOINT,
    "openid.claimed_id": claimedId,
    "openid.identity": claimedId,
    "openid.return_to": returnTo,
    "openid.response_nonce": `${new Date().toISOString().slice(0, 19)}Z${crypto.randomUUID()}`,
    "openid.assoc_handle": "1234567890",
    "openid.signed":
      "signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle",
    "openid.sig": "sig=",
  })) {
    callback.searchParams.set(key, value);
  }
  return callback;
};

afterEach(() => {
  mock.restore();
});

it("refuses to start a link when the browser session is another user", async () => {
  const auth = createAuth();
  const alice = await signUp(auth, "alice@example.com");
  const bob = await signUp(auth, "bob@example.com");

  const response = await startLink(auth, alice.cookie, {
    provider: "steam",
    expectedUserId: bob.userId,
  });

  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ code: "wrong_account" });
});

const ownerOf = async (
  auth: TestAuth,
  providerId: string,
  accountId: string,
) => {
  const ctx = await auth.$context;
  const account = await ctx.internalAdapter.findAccountByKey({
    providerId,
    accountId,
  });
  return account?.userId;
};

it("links Steam when the callback arrives in the session that started the link", async () => {
  const auth = createAuth();
  const alice = await signUp(auth, "alice@example.com");

  const start = await startLink(auth, alice.cookie, {
    provider: "steam",
    expectedUserId: alice.userId,
    callbackURL: "https://evil.example/",
  });
  expect(start.status).toBe(200);
  const { url } = await start.json();

  mockSteamVerification();
  const response = await auth.handler(
    new Request(steamCallbackFor(returnToOf(url)), {
      headers: { cookie: `${alice.cookie}; ${cookiesOf(start)}` },
    }),
  );

  expect(response.headers.get("location")).toBe(
    `${ORIGIN}/link/done?provider=steam`,
  );
  expect(await ownerOf(auth, "steam", STEAM_ID)).toBe(alice.userId);
});

it("refuses a Steam link whose callback arrives after the browser switched to another user", async () => {
  const auth = createAuth();
  const alice = await signUp(auth, "alice@example.com");
  const bob = await signUp(auth, "bob@example.com");

  const start = await startLink(auth, alice.cookie, {
    provider: "steam",
    expectedUserId: alice.userId,
  });
  const { url } = await start.json();

  mockSteamVerification();
  const response = await auth.handler(
    new Request(steamCallbackFor(returnToOf(url)), {
      headers: { cookie: `${bob.cookie}; ${cookiesOf(start)}` },
    }),
  );

  expect(response.headers.get("location")).toBe(
    `${ORIGIN}/link/done?provider=steam&error=link_session_ended`,
  );
  expect(await ownerOf(auth, "steam", STEAM_ID)).toBeUndefined();
});

it("refuses to link a SteamID that another user already owns", async () => {
  const auth = createAuth();
  const alice = await signUp(auth, "alice@example.com");
  const bob = await signUp(auth, "bob@example.com");
  const ctx = await auth.$context;
  await ctx.internalAdapter.createAccount({
    userId: bob.userId,
    providerId: "steam",
    accountId: STEAM_ID,
  });

  const start = await startLink(auth, alice.cookie, {
    provider: "steam",
    expectedUserId: alice.userId,
  });
  const { url } = await start.json();
  mockSteamVerification();
  const response = await auth.handler(
    new Request(steamCallbackFor(returnToOf(url)), {
      headers: { cookie: `${alice.cookie}; ${cookiesOf(start)}` },
    }),
  );

  expect(response.headers.get("location")).toBe(
    `${ORIGIN}/link/done?provider=steam&error=account_already_linked_to_different_user`,
  );
  const owner = await ctx.internalAdapter.findAccountByKey({
    providerId: "steam",
    accountId: STEAM_ID,
  });
  expect(owner?.userId).toBe(bob.userId);
});

it("rejects a Steam sign-in callback opened in a browser that did not start it", async () => {
  const auth = createAuth();
  const start = await auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-in/steam`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN },
      body: JSON.stringify({
        email: "attacker@example.com",
        callbackURL: `${ORIGIN}/`,
      }),
    }),
  );
  const { url } = await start.json();
  mockSteamVerification();

  const response = await auth.handler(
    new Request(steamCallbackFor(returnToOf(url))),
  );

  expect(response.headers.get("location")).toContain("error=state_mismatch");
  expect(cookiesOf(response)).not.toContain("session_token");
  const ctx = await auth.$context;
  expect(
    await ctx.internalAdapter.findAccountByKey({
      providerId: "steam",
      accountId: STEAM_ID,
    }),
  ).toBeNull();
});

const DISCORD_ID = "80351110224678912";

const mockDiscord = (profile: { id: string; email: string }) =>
  spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      Response.json({
        access_token: "discord-access",
        token_type: "Bearer",
        expires_in: 3600,
        scope: "identify email",
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        ...profile,
        username: "haze",
        global_name: "Haze",
        avatar: null,
        discriminator: "0",
        verified: true,
      }),
    );

/** What Discord redirects the browser to after the user approves `authorizationURL`. */
const discordCallbackFor = (authorizationURL: string) => {
  const callback = new URL(`${ORIGIN}/api/auth/callback/discord`);
  callback.searchParams.set("code", "discord-code");
  callback.searchParams.set(
    "state",
    new URL(authorizationURL).searchParams.get("state") ?? "",
  );
  return callback;
};

it("links Discord when the session that started the link is still signed in", async () => {
  const auth = createAuth();
  const alice = await signUp(auth, "alice@example.com");

  const start = await startLink(auth, alice.cookie, {
    provider: "discord",
    expectedUserId: alice.userId,
  });
  expect(start.status).toBe(200);
  const { url } = await start.json();

  mockDiscord({ id: DISCORD_ID, email: "haze@example.com" });
  const response = await auth.handler(
    new Request(discordCallbackFor(url), {
      headers: { cookie: `${alice.cookie}; ${cookiesOf(start)}` },
    }),
  );

  expect(response.headers.get("location")).toBe(
    `${ORIGIN}/link/done?provider=discord`,
  );
  expect(await ownerOf(auth, "discord", DISCORD_ID)).toBe(alice.userId);
});

it("refuses a Discord link after the session that started it signed out", async () => {
  const auth = createAuth();
  const alice = await signUp(auth, "alice@example.com");

  const start = await startLink(auth, alice.cookie, {
    provider: "discord",
    expectedUserId: alice.userId,
  });
  const { url } = await start.json();
  await auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-out`, {
      method: "POST",
      headers: { Origin: ORIGIN, cookie: alice.cookie },
    }),
  );

  mockDiscord({ id: DISCORD_ID, email: "haze@example.com" });
  const response = await auth.handler(
    new Request(discordCallbackFor(url), {
      headers: { cookie: cookiesOf(start) },
    }),
  );

  expect(response.headers.get("location")).toContain(
    `${ORIGIN}/link/done?provider=discord&error=unable_to_link_account`,
  );
  expect(await ownerOf(auth, "discord", DISCORD_ID)).toBeUndefined();
});

it("refuses a Discord sign-in that would add a second Discord account to a user", async () => {
  const auth = createAuth();
  const alice = await signUp(auth, "alice@example.com");
  const ctx = await auth.$context;
  await ctx.internalAdapter.updateUser(alice.userId, { emailVerified: true });
  await ctx.internalAdapter.createAccount({
    userId: alice.userId,
    providerId: "discord",
    accountId: DISCORD_ID,
  });

  const start = await auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-in/social`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN },
      body: JSON.stringify({ provider: "discord", callbackURL: `${ORIGIN}/` }),
    }),
  );
  const { url } = await start.json();

  const otherDiscordId = "80351110224678913";
  mockDiscord({ id: otherDiscordId, email: "alice@example.com" });
  await auth.handler(
    new Request(discordCallbackFor(url), {
      headers: { cookie: cookiesOf(start) },
    }),
  );

  expect(await ownerOf(auth, "discord", otherDiscordId)).toBeUndefined();
});
