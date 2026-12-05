import { beforeEach, describe, expect, mock, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";

interface SyncAnswer {
  status: number;
  body: { discoverable: boolean } | { error: string };
}

let answers: SyncAnswer[] = [];
const invoke = mock(async () => answers.shift());
const actualCore = await import("@tauri-apps/api/core");
mock.module("@tauri-apps/api/core", () => ({ ...actualCore, invoke }));
mock.module("@deadlock-mods/ui/components/sonner", () => ({ toast: {} }));
mock.module("@/lib/plugins", () => ({ getPlugins: () => [] }));
mock.module("@/lib/sync/use-sync-auth", () => ({ useSyncLogout: () => ({}) }));

const { ownProfileQuery } = await import("./use-squads");

const SERVER = "https://sync.example.com";

const fetchOwnProfile = () =>
  new QueryClient().fetchQuery({
    ...ownProfileQuery(SERVER),
    retryDelay: 0,
  });

beforeEach(() => {
  answers = [];
  invoke.mockClear();
});

describe("own profile query", () => {
  test("retries a failure that is not a missing route", async () => {
    answers = [
      { status: 503, body: { error: "Unavailable" } },
      { status: 200, body: { discoverable: false } },
    ];
    expect(await fetchOwnProfile()).toEqual({ discoverable: false });
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  test("gives up at once on a server without the route", async () => {
    answers = [{ status: 404, body: { error: "Not found" } }];
    await expect(fetchOwnProfile()).rejects.toMatchObject({ status: 404 });
    expect(invoke).toHaveBeenCalledTimes(1);
  });
});
