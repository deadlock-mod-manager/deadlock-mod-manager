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
    command === "sync_login_status" ? { signedIn: false, steamId: null } : null,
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
mock.module("@/lib/squads/use-publish-game-status", () => ({
  usePublishGameStatus: () => undefined,
}));
mock.module("@/components/squads/squad-reception-renderer", () => ({
  SquadReceptionRenderer: () => null,
}));
mock.module("./suggest-to-squad-host", () => ({
  SuggestToSquadHost: () => null,
}));
// A static render runs no effects, so this one runs them while rendering.
const cleanups: (() => void)[] = [];
mock.module("react", () => ({
  ...React,
  useEffect: (effect: () => void | (() => void)) => {
    const cleanup = effect();
    if (cleanup) cleanups.push(cleanup);
  },
}));

const { QueryClientProvider } = await import("@tanstack/react-query");
const { queryClient } = await import("@/lib/client");
const { clearTokens, setTokens } = await import("@/lib/auth/token");
const { usePersistedStore } = await import("@/lib/store");
const { dmmSquadsOrigin } = await import("@/lib/sync/dmm-squads-backend");
const { SquadsRuntime } = await import("./squads-runtime");

const SHARING_PATH = "/api/v2/squads-sync/v1/squads/dmm-friends/me";
const initialState = usePersistedStore.getState();

/** What the DMM API holds for the user, and how it answers. */
type FakeDmmApi = {
  sharesSkins: boolean;
  /** Whether the account has a linked Steam account, without which the API refuses. */
  steamLinked: boolean;
  /** Statuses the next sharing requests get instead of a success. */
  failures: number[];
  sharingRequests: boolean[];
};
let server: FakeDmmApi;

const answer = (request: Request, body: string): Response => {
  const { pathname } = new URL(request.url);
  if (pathname === "/api/v3/friends/me") {
    return Response.json({
      userId: "user-1",
      steamId: "76561198000000001",
      discordId: null,
      discordUsername: null,
      searchable: false,
      displayName: null,
    });
  }
  if (request.method === "PATCH" && pathname === SHARING_PATH) {
    const { sharesSkins }: { sharesSkins: boolean } = JSON.parse(body);
    server.sharingRequests.push(sharesSkins);
    if (!server.steamLinked) {
      return Response.json(
        { data: { reason: "steamNotLinked" } },
        { status: 403 },
      );
    }
    const failure = server.failures.shift();
    // A gateway that gives up may still have passed the request on.
    if (failure === undefined || failure === 504) {
      server.sharesSkins = sharesSkins;
    }
    if (failure !== undefined) {
      return new Response("<html></html>", { status: failure });
    }
  }
  if (pathname.endsWith("/v1/loadout")) {
    return Response.json({
      revision: 1,
      updatedAt: "2026-12-22T00:00:00.000Z",
      ...JSON.parse(body),
    });
  }
  return new Response(null, { status: 204 });
};

const signIn = () =>
  setTokens({
    access_token: "token",
    refresh_token: "refresh",
    expires_in: 86_400,
    token_type: "Bearer",
  });

/** Lets debounced work start and its requests finish. */
const settle = async (ms = 10_000) => {
  for (let elapsed = 0; elapsed < ms; elapsed += 500) {
    jest.advanceTimersByTime(500);
    await setImmediate();
  }
};

const start = async () => {
  renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <SquadsRuntime />
    </QueryClientProvider>,
  );
  await settle();
};

describe("sharing skins with DMM friends", () => {
  beforeEach(async () => {
    server = {
      sharesSkins: true,
      steamLinked: true,
      failures: [],
      sharingRequests: [],
    };
    jest.useFakeTimers();
    await signIn();
    usePersistedStore.setState({
      ...initialState,
      experimentalFeatures: {
        ...initialState.experimentalFeatures,
        squads: true,
      },
      syncServerUrl: dmmSquadsOrigin(),
      receptionDefault: "ask",
      shareSkins: false,
    });
  });

  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    await clearTokens();
    queryClient.clear();
    jest.useRealTimers();
  });

  it("repairs an account the server still holds as not sharing, once", async () => {
    server.sharesSkins = false;
    usePersistedStore.setState({ shareSkins: true });
    await start();
    await signIn();
    await settle();
    expect(server.sharingRequests).toEqual([true]);
  });

  it("tells the server when the user turns sharing off", async () => {
    usePersistedStore.setState({ shareSkins: true });
    await start();
    usePersistedStore.getState().setShareSkins(false);
    await settle();
    expect(server.sharesSkins).toBe(false);
  });

  it("tells the server nothing until setup is saved, then the saved choice", async () => {
    usePersistedStore.setState({ receptionDefault: null });
    await start();
    expect(server.sharingRequests).toEqual([]);
    usePersistedStore.getState().setReceptionDefault("ask");
    await settle();
    expect(server.sharesSkins).toBe(false);
  });

  // 200 and 403 here come from something in between, such as a login page or a firewall.
  it.each([200, 403, 503])(
    "sends the choice again by itself after an unexplained %d",
    async (status) => {
      server.sharesSkins = false;
      server.failures = [status];
      usePersistedStore.setState({ shareSkins: true });
      await start();
      expect(server.sharesSkins).toBe(false);
      await settle(70_000);
      expect(server.sharingRequests).toEqual([true, true]);
      expect(server.sharesSkins).toBe(true);
    },
  );

  it("sends a choice switched back after an answer that was lost", async () => {
    usePersistedStore.setState({ shareSkins: true });
    await start();
    server.failures = [504];
    usePersistedStore.getState().setShareSkins(false);
    await settle();
    usePersistedStore.getState().setShareSkins(true);
    await settle();
    expect(server.sharesSkins).toBe(true);
  });

  it("tells the server again for the next account that signs in", async () => {
    usePersistedStore.setState({ shareSkins: true });
    await start();
    await clearTokens();
    server.sharesSkins = false;
    await signIn();
    await settle();
    expect(server.sharesSkins).toBe(true);
  });

  it("sends a setup saved again after a stay on another server", async () => {
    usePersistedStore.setState({ shareSkins: true });
    await start();
    const { setSyncServerUrl, setShareSkins, setReceptionDefault } =
      usePersistedStore.getState();
    setSyncServerUrl("https://sync.example");
    await settle();
    server.sharesSkins = false;
    setSyncServerUrl(dmmSquadsOrigin());
    setShareSkins(true);
    setReceptionDefault("ask");
    await settle();
    expect(server.sharesSkins).toBe(true);
  });

  it.each([
    { refusal: "without a linked Steam account", steamLinked: false },
    { refusal: "when the API lacks the route", steamLinked: true },
  ])("asks once $refusal", async ({ steamLinked }) => {
    server.steamLinked = steamLinked;
    server.failures = [404, 404, 404];
    usePersistedStore.setState({ shareSkins: true });
    await start();
    await settle(130_000);
    expect(server.sharingRequests).toEqual([true]);
  });

  it("leaves another server's per-squad choices alone", async () => {
    usePersistedStore.setState({
      shareSkins: true,
      syncServerUrl: "https://sync.example",
    });
    await start();
    expect(server.sharingRequests).toEqual([]);
  });
});
