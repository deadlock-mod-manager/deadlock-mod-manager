import { beforeEach, describe, expect, it, mock } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as tauriCore from "@tauri-apps/api/core";
import { renderToStaticMarkup } from "react-dom/server";

type CheckArgs = {
  profileFolder: string | null;
  modIds: string[] | null;
  force: boolean;
};
const checks: {
  args: CheckArgs;
  finish: (historyChanged?: boolean) => void;
  fail: () => void;
}[] = [];
const refreshes: (string | null)[] = [];

mock.module("@tauri-apps/api/core", () => ({
  ...tauriCore,
  invoke: (command: string, args: CheckArgs) => {
    if (command === "refresh_mod_fixes") {
      refreshes.push(args.profileFolder);
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      checks.push({
        args,
        finish: (historyChanged = false) =>
          resolve({
            report: { gameBuild: null, previousGameBuild: null, mods: [] },
            historyChanged,
          }),
        fail: () => reject(new Error("check failed")),
      });
    });
  },
}));
mock.module("@/lib/plugins", () => ({ getPlugins: () => [] }));
mock.module("@/components/providers/compatibility-review", () => ({
  useCompatibilityReview: () => async () => false,
}));
mock.module("@deadlock-mods/ui/components/sonner", () => ({
  toast: { success: () => {}, error: () => {} },
}));

const { useCheckModHealth } = await import("./use-mod-health");
const { usePersistedStore } = await import("@/lib/store");

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const renderCheck = () => {
  usePersistedStore.setState({ gamePath: "/game" });
  const callbacks: ReturnType<typeof useCheckModHealth>[] = [];
  const Probe = () => {
    callbacks.push(useCheckModHealth());
    return null;
  };
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <Probe />
    </QueryClientProvider>,
  );
  const check = callbacks[0];
  if (!check) throw new Error("useCheckModHealth did not render");
  return check;
};

describe("useCheckModHealth", () => {
  beforeEach(() => {
    checks.length = 0;
    refreshes.length = 0;
  });

  // A library change in another profile, such as a download that lands there
  // after a profile switch, must not drop the check queued for this one.
  it("keeps a queued check for each profile while another check runs", async () => {
    const check = renderCheck();

    check({ profileFolder: "running" });
    await settle();
    check({ profileFolder: "active", modIds: ["a"], force: true });
    check({ profileFolder: "inactive" });
    check({ profileFolder: "active", modIds: ["b"] });
    await settle();
    expect(checks.map(({ args }) => args.profileFolder)).toEqual(["running"]);
    for (let index = 0; index < 3; index++) {
      checks[index]?.finish();
      await settle();
    }

    expect(checks.map(({ args }) => args)).toEqual([
      { profileFolder: "running", modIds: null, force: false },
      { profileFolder: "active", modIds: ["a", "b"], force: true },
      { profileFolder: "inactive", modIds: null, force: false },
    ]);
  });

  // The check at app start learns new game data while the start's own refresh
  // is queued. Each repair rebuild takes many seconds.
  it("rebuilds each profile's repairs once, after the last queued check", async () => {
    const check = renderCheck();

    check({ profileFolder: null, force: true });
    await settle();
    check({ profileFolder: null, refreshFixes: true });
    check({ profileFolder: "other", refreshFixes: true });
    checks[0]?.finish(true);
    await settle();
    checks[1]?.finish();
    await settle();
    expect(checks).toHaveLength(3);
    expect(refreshes).toEqual([]);

    checks[2]?.finish();
    await settle();
    expect(refreshes).toEqual([null, "other"]);
  });

  it("still rebuilds repairs when the check fails", async () => {
    const check = renderCheck();

    check({ profileFolder: null, refreshFixes: true });
    await settle();
    expect(refreshes).toEqual([]);
    checks[0]?.fail();
    await settle();
    expect(refreshes).toEqual([null]);
  });
});
