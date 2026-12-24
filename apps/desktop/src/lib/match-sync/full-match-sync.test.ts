import { beforeEach, describe, expect, it, mock } from "bun:test";
import type {
  AccountStatus,
  MatchSyncProgress,
  MatchSyncStatus,
} from "@/hooks/use-match-sync";

interface SyncEvent {
  payload: MatchSyncProgress | { message: string };
}

const listeners = new Map<string, (event: SyncEvent) => void>();
const results: string[] = [];
let status: MatchSyncStatus;
let duringSync = () => {};

const record =
  (kind: string) => (title: string, options?: { description?: string }) => {
    results.push([kind, title, options?.description].filter(Boolean).join(" "));
  };
mock.module("@/lib/plugins", () => ({ getPlugins: () => [] }));
mock.module("@deadlock-mods/ui/components/sonner", () => ({
  toast: {
    success: record("success"),
    warning: record("warning"),
    error: record("error"),
    info: record("info"),
    dismiss: () => results.push("dismissed"),
  },
}));
const event = await import("@tauri-apps/api/event");
mock.module("@tauri-apps/api/event", () => ({
  ...event,
  listen: async (name: string, handler: (event: SyncEvent) => void) => {
    listeners.set(name, handler);
    return () => listeners.delete(name);
  },
}));
const core = await import("@tauri-apps/api/core");
mock.module("@tauri-apps/api/core", () => ({
  ...core,
  invoke: async (command: string) => {
    if (command !== "get_match_sync_status") return null;
    duringSync();
    return status;
  },
}));

const { cancelFullMatchSync, startFullMatchSync } =
  await import("./full-match-sync");
const { createInstance } = await import("i18next");
const i18n = createInstance();
await i18n.init({ lng: "cimode" });

const account = (
  accountName: string,
  changes: Partial<AccountStatus> = {},
): AccountStatus => ({
  steamId64: 1,
  accountId: 1,
  accountName,
  quotaLimit: 40,
  quotaRemaining: 10,
  quotaResetAt: null,
  fullSyncComplete: true,
  gcUnavailable: false,
  excluded: false,
  ...changes,
});

const report = (accountName: string, fetched: number, running: boolean) =>
  listeners.get("match-sync-progress")?.({
    payload: {
      accountName,
      accountIndex: 1,
      accountTotal: 1,
      progress: {
        fetched,
        skipped: 0,
        backfilled: 0,
        running,
        quotaReached: false,
        rateLimited: false,
        quotaRemaining: 10,
      },
    },
  });

const runSync = async () => {
  await startFullMatchSync(i18n.t);
  const deadline = Date.now() + 1000;
  while (listeners.size > 0 && Date.now() < deadline) await Bun.sleep(0);
  expect(results.shift()).toBe("info matchSync.fullSync.started");
  return results;
};

describe("full match sync result", () => {
  beforeEach(() => {
    results.length = 0;
    duringSync = () => {};
    status = {
      enabled: true,
      consentAccepted: true,
      fullSyncRunning: false,
      sessionFetches: 0,
      accounts: [account("one")],
    };
  });

  it("reports the end once, without a background pass's numbers", async () => {
    duringSync = () => {
      report("one", 9, false);
      report("one", 0, true);
      report("one", 0, false);
    };
    expect(await runSync()).toEqual(["success matchSync.fullSync.nothingNew"]);
  });

  it("doesn't claim to be caught up when an account wasn't checked", async () => {
    status.accounts.push(account("two", { gcUnavailable: true }));
    duringSync = () => report("one", 3, false);
    expect(await runSync()).toEqual(["warning matchSync.fullSync.incomplete"]);
  });

  it("reports an error from the backend", async () => {
    duringSync = () =>
      listeners.get("match-sync-error")?.({ payload: { message: "Offline" } });
    expect(await runSync()).toEqual([
      "error matchSync.fullSync.failed Offline",
    ]);
  });

  it("stays quiet when the user cancels", async () => {
    const cancelled: Promise<void>[] = [];
    duringSync = () => {
      cancelled.push(cancelFullMatchSync());
    };
    expect(await runSync()).toEqual(["dismissed"]);
    await Promise.all(cancelled);
  });
});
