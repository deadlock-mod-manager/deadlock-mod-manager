import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
  mock,
} from "bun:test";
import { setImmediate } from "node:timers/promises";
import { QueryClientProvider } from "@tanstack/react-query";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

mock.module("@tauri-apps/plugin-os", () => ({ platform: () => "windows" }));
mock.module("@/lib/plugins", () => ({ getPlugins: () => [] }));
mock.module("@/hooks/use-install-with-collection", () => ({
  default: () => undefined,
}));
mock.module("@deadlock-mods/ui/components/sonner", () => ({ toast: {} }));
const actualCore = await import("@tauri-apps/api/core");
mock.module("@tauri-apps/api/core", () => ({
  ...actualCore,
  invoke: async (command: string) =>
    command === "get_auth_token" ? storedToken : null,
}));
const actualEvent = await import("@tauri-apps/api/event");
mock.module("@tauri-apps/api/event", () => ({
  ...actualEvent,
  listen: async () => () => undefined,
}));
mock.module("@/lib/fetch", () => ({
  fetch: async (...input: ConstructorParameters<typeof Request>) => {
    const request = new Request(...input);
    return answer(request, await request.text());
  },
}));
let storedToken: string | null = null;
// A static render runs no effects, so this one runs them while rendering.
const cleanups: (() => void)[] = [];
mock.module("react", () => ({
  ...React,
  useEffect: (effect: () => void | (() => void)) => {
    const cleanup = effect();
    if (cleanup) cleanups.push(cleanup);
  },
}));

const { queryClient } = await import("@/lib/client");
const { clearTokens, loadStoredTokens, setTokens } =
  await import("@/lib/auth/token");
const { usePersistedStore } = await import("@/lib/store");
const { setSharesMods } = await import("./friends-api");
const { friendsMeKey, useDmmSquadsLoginSync } = await import("./use-friends");
const { placeholderModFromManifest } =
  await import("@/lib/store/utils/manifest-install-state");
const { ModStatus } = await import("@/types/mods");
const { BISECT_SESSION_VERSION } = await import("@/lib/store/slices/bisect");
const { createBisect } = await import("@/lib/bisect/search");
const { usePublishMods } = await import("./use-publish-mods");

const initialState = usePersistedStore.getState();

/** The signed-in account as the DMM API holds it; `mods` is null while it shares nothing. */
type Account = { mods: string[] | null };
let account: Account;
let publishes: string[][];
let failures: number[];
let whileAccountLoads: (() => void) | undefined;
let heldAccount: Promise<Response> | undefined;

const me = () =>
  Response.json({
    userId: "user-1",
    steamId: null,
    discordId: null,
    discordUsername: null,
    searchable: false,
    displayName: null,
    sharesMods: account.mods !== null,
  });

const answer = (
  request: Request,
  body: string,
): Response | Promise<Response> => {
  const { pathname } = new URL(request.url);
  if (pathname === "/api/v3/friends/me") {
    whileAccountLoads?.();
    return heldAccount ?? me();
  }
  if (pathname === "/api/v3/friends/me/shares-mods") {
    const { sharesMods }: { sharesMods: boolean } = JSON.parse(body);
    account.mods = sharesMods ? (account.mods ?? []) : null;
    return me();
  }
  if (pathname === "/api/v3/friends/me/mods") {
    const { remoteIds }: { remoteIds: string[] } = JSON.parse(body);
    publishes.push(remoteIds);
    const failure = failures.shift();
    if (failure !== undefined) return new Response(null, { status: failure });
    if (account.mods) account.mods = remoteIds;
    return Response.json({ sharing: account.mods !== null });
  }
  return new Response(null, { status: 404 });
};

const signIn = () =>
  setTokens({
    access_token: "token",
    refresh_token: "refresh",
    expires_in: 86_400,
    token_type: "Bearer",
  });

/** Lets debounced work start and its requests finish. */
const settle = async (ms = 5000) => {
  for (let elapsed = 0; elapsed < ms; elapsed += 500) {
    jest.advanceTimersByTime(500);
    await setImmediate();
  }
};

const Publisher = () => {
  useDmmSquadsLoginSync();
  usePublishMods();
  return null;
};
const start = async () => {
  renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <Publisher />
    </QueryClientProvider>,
  );
  await settle();
};
/** What the switch in the friends panel does. */
const toggle = async (sharesMods: boolean) =>
  queryClient.setQueryData(friendsMeKey, await setSharesMods(sharesMods));

/** Leaves exactly these mods on in the active profile. */
const turnOn = (...remoteIds: string[]) => {
  const vpks = ["pak01_dir.vpk"];
  usePersistedStore.setState({
    localMods: remoteIds.map((remoteId) => ({
      ...placeholderModFromManifest(
        remoteId,
        {
          enabled: true,
          shard: 0,
          currentVpks: vpks,
          disabledVpks: [],
          originalVpkNames: vpks,
        },
        vpks,
      ),
      status: ModStatus.Installed,
    })),
  });
  for (const remoteId of remoteIds) {
    usePersistedStore.getState().setModEnabledInCurrentProfile(remoteId, true);
  }
};

/** Starts looking for a broken mod, which turns mods off. */
const startBisect = () => {
  usePersistedStore.getState().setBisectSession({
    version: BISECT_SESSION_VERSION,
    profileId: initialState.activeProfileId,
    startedAt: "2027-01-02T12:00:00.000Z",
    originalEnabled: ["10"],
    loadOrder: ["10"],
    candidates: ["10"],
    algo: createBisect(["10"]),
    config: [],
    round: 1,
    stage: "playing",
    crashDetected: false,
    culprits: null,
    disableOnFinish: [],
    history: [],
  });
  turnOn();
};

describe("sharing mods with friends", () => {
  beforeEach(async () => {
    account = { mods: null };
    publishes = [];
    failures = [];
    whileAccountLoads = undefined;
    heldAccount = undefined;
    storedToken = null;
    jest.useFakeTimers();
    await signIn();
    usePersistedStore.setState(initialState);
    turnOn("10");
  });

  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    await clearTokens();
    queryClient.clear();
    jest.useRealTimers();
  });

  it("sends nothing until the account shares, then the list and its changes", async () => {
    await start();
    turnOn("10", "20");
    await settle();
    expect(publishes).toEqual([]);

    await toggle(true);
    await settle();
    turnOn("20");
    await settle();
    expect(publishes).toEqual([["10", "20"], ["20"]]);
  });

  it("sends the list again when sharing goes off and straight back on", async () => {
    account.mods = [];
    await start();
    expect(account.mods).toEqual(["10"]);
    await toggle(false);
    await toggle(true);
    await settle();
    expect(account.mods).toEqual(["10"]);
  });

  it("tries again by itself after a failure", async () => {
    account.mods = [];
    failures = [503, 503];
    await start();
    expect(account.mods).toEqual([]);
    await settle(70_000);
    expect(account.mods).toEqual(["10"]);
  });

  it("sends the list again for the next account that signs in", async () => {
    account.mods = [];
    await start();
    await clearTokens();
    account = { mods: [] };
    await signIn();
    await settle();
    expect(account.mods).toEqual(["10"]);
  });

  it("ignores the last account's late answer after an account change", async () => {
    const late = Promise.withResolvers<Response>();
    heldAccount = late.promise;
    await start();
    const lastAccount = me();
    await clearTokens();
    heldAccount = undefined;
    account = { mods: [] };
    await signIn();
    late.resolve(lastAccount);
    await settle();
    expect(account.mods).toEqual(["10"]);
  });

  it("sends the list once a stored sign-in that loads late is there", async () => {
    account.mods = [];
    await clearTokens();
    await start();
    expect(publishes).toEqual([]);
    storedToken = JSON.stringify({
      accessToken: "token",
      refreshToken: "refresh",
      expiresAt: Date.now() + 86_400_000,
    });
    await loadStoredTokens();
    await settle(70_000);
    expect(account.mods).toEqual(["10"]);
  });

  it("keeps the list while the search for a broken mod turns mods off", async () => {
    account.mods = [];
    await start();
    startBisect();
    await settle();
    expect(publishes).toEqual([["10"]]);
  });

  it("sends nothing when that search starts while the account loads", async () => {
    account.mods = [];
    whileAccountLoads = startBisect;
    await start();
    expect(publishes).toEqual([]);
  });
});
