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
  invoke: async () => null,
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
const { clearTokens, setTokens } = await import("@/lib/auth/token");
const { usePersistedStore } = await import("@/lib/store");
const { dmmSquadsOrigin } = await import("@/lib/sync/dmm-squads-backend");
const { usePublishSharing } = await import("./use-publish-sharing");

const SHARING_PATH = "/api/v2/squads-sync/v1/squads/dmm-friends/me";
const initialState = usePersistedStore.getState();

/** What the DMM API holds for the user, and how it answers. */
type FakeDmmApi = {
  sharesSkins: boolean;
  steamLinked: boolean;
  /** Runs while the app waits for its login check. */
  duringLoginCheck?: () => void;
  /** Statuses the next sharing requests get instead of a success. */
  failures: number[];
  sharingRequests: boolean[];
};
let server: FakeDmmApi;

const answer = (request: Request, body: string): Response => {
  const { pathname } = new URL(request.url);
  if (pathname === "/api/v3/friends/me") {
    server.duringLoginCheck?.();
    return Response.json({
      userId: "user-1",
      steamId: server.steamLinked ? "76561198000000001" : null,
      discordId: null,
      discordUsername: null,
      searchable: false,
      displayName: null,
    });
  }
  if (request.method === "PATCH" && pathname === SHARING_PATH) {
    const { sharesSkins }: { sharesSkins: boolean } = JSON.parse(body);
    server.sharingRequests.push(sharesSkins);
    const failure = server.failures.shift();
    // A gateway that gives up may still have passed the request on.
    if (failure === undefined || failure === 504) {
      server.sharesSkins = sharesSkins;
    }
    if (failure !== undefined) {
      return new Response("<html></html>", { status: failure });
    }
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

const Publisher = () => {
  usePublishSharing();
  return null;
};

const start = async () => {
  renderToStaticMarkup(<Publisher />);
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

  it("tells the server nothing until setup is saved, then the saved choice", async () => {
    usePersistedStore.setState({ receptionDefault: null });
    await start();
    expect(server.sharingRequests).toEqual([]);
    usePersistedStore.getState().setReceptionDefault("ask");
    await settle();
    expect(server.sharesSkins).toBe(false);
  });

  it("sends the choice again by itself after a failure", async () => {
    server.sharesSkins = false;
    server.failures = [503];
    usePersistedStore.setState({ shareSkins: true });
    await start();
    expect(server.sharesSkins).toBe(false);
    await settle(70_000);
    expect(server.sharingRequests).toEqual([true, true]);
    expect(server.sharesSkins).toBe(true);
  });

  it("sends a choice switched back after an answer that was lost", async () => {
    usePersistedStore.setState({ shareSkins: true });
    await start();
    server.failures = [504];
    usePersistedStore.getState().setShareSkins(false);
    await settle();
    expect(server.sharesSkins).toBe(false);
    usePersistedStore.getState().setShareSkins(true);
    await settle();
    expect(server.sharesSkins).toBe(true);
  });

  it("never sends a choice taken back during the login check", async () => {
    usePersistedStore.setState({ shareSkins: true });
    server.duringLoginCheck = () =>
      usePersistedStore.getState().setShareSkins(false);
    await start();
    expect(server.sharingRequests).toEqual([false]);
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

  it("sends the choice once a Steam account is linked", async () => {
    server.steamLinked = false;
    usePersistedStore.setState({ shareSkins: true });
    await start();
    expect(server.sharingRequests).toEqual([]);
    server.steamLinked = true;
    await settle(70_000);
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
