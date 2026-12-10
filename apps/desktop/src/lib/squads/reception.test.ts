import { describe, expect, it, mock } from "bun:test";
import { setImmediate } from "node:timers/promises";
import type { State } from "@/lib/store";
import { placeholderModFromManifest } from "@/lib/store/utils/manifest-install-state";
import type { CycleOutcome, MissingSquadSkin } from "./reception";

const storeState: Pick<
  State,
  "syncServerUrl" | "experimentalFeatures" | "hotSwapEnabled"
> = {
  syncServerUrl: "https://sync.example.com",
  hotSwapEnabled: false,
  experimentalFeatures: {
    "custom-maps": false,
    "mod-foundry": false,
    "performance-configs": false,
    "cloud-backup": false,
    plugins: false,
    squads: true,
  },
};

mock.module("@/lib/store", () => ({
  usePersistedStore: { getState: () => storeState },
}));
mock.module("@/lib/logger", () => {
  const log = {
    withMetadata: () => log,
    withError: () => log,
    warn: () => undefined,
    info: () => undefined,
  };
  return { createLogger: () => log, default: log };
});

const {
  changingFiles,
  launchReceptionBudget,
  requestReception,
  setReceptionCycle,
} = await import("./reception");

const notCancelled = new AbortController().signal;
const BLOCKED: CycleOutcome = { kind: "blocked" };

const missingSkin: MissingSquadSkin = {
  memberId: "alice",
  memberName: "Alice",
  heroKey: "haze",
  mod: { remoteId: "h1", submissionType: "mod" },
  listed: placeholderModFromManifest(
    "h1",
    {
      enabled: false,
      shard: 0,
      currentVpks: [],
      disabledVpks: [],
      originalVpkNames: [],
    },
    [],
  ),
};

describe("squad reception queue", () => {
  it("never runs two cycles at once and folds requests into the one waiting", async () => {
    const events: string[] = [];
    const first = Promise.withResolvers<void>();
    setReceptionCycle(async (trigger) => {
      events.push(`start ${trigger}`);
      if (trigger === "startup") await first.promise;
      events.push(`end ${trigger}`);
      return BLOCKED;
    });

    const startup = requestReception("startup");
    expect(requestReception("signIn")).toBe(startup);
    await setImmediate();
    const poll = requestReception("poll");
    expect(requestReception("change")).toBe(poll);
    first.resolve();
    await Promise.all([startup, poll]);

    expect(events).toEqual([
      "start startup",
      "end startup",
      "start poll",
      "end poll",
    ]);
  });

  it("keeps the queue going after a cycle throws", async () => {
    const ran: string[] = [];
    setReceptionCycle(async (trigger) => {
      ran.push(trigger);
      if (trigger === "poll") throw new Error("server down");
      return BLOCKED;
    });

    await requestReception("poll");
    await requestReception("gameClosed");

    expect(ran).toEqual(["poll", "gameClosed"]);
  });

  it("lets the launch wait for a swap in flight but not for a cycle still fetching", async () => {
    const fetching = Promise.withResolvers<void>();
    const swapping = Promise.withResolvers<void>();
    setReceptionCycle(async () => {
      await fetching.promise;
      return BLOCKED;
    });
    const background = requestReception("poll");

    await launchReceptionBudget(notCancelled, 60_000).settle();

    let swapped = false;
    void changingFiles(async () => {
      await swapping.promise;
      swapped = true;
    });
    const settled = launchReceptionBudget(notCancelled, 60_000).settle();
    swapping.resolve();
    await settled;
    expect(swapped).toBe(true);
    fetching.resolve();
    await background;
  });

  it("stops waiting at the launch deadline and tells the cycle to start no new swap", async () => {
    let deadline: AbortSignal | undefined;
    setReceptionCycle(async (_, signal) => {
      deadline = signal;
      await new Promise((resolve) =>
        signal?.addEventListener("abort", resolve),
      );
      return BLOCKED;
    });

    await launchReceptionBudget(notCancelled, 1).receive();

    expect(deadline?.aborted).toBe(true);
  });

  it("waits past the launch deadline for a swap that has begun", async () => {
    const deadlinePassed = Promise.withResolvers<void>();
    const swapping = Promise.withResolvers<void>();
    let swapped = false;
    setReceptionCycle(async (_, signal) => {
      await changingFiles(async () => {
        signal?.addEventListener("abort", () => deadlinePassed.resolve());
        await swapping.promise;
        swapped = true;
      });
      return BLOCKED;
    });

    const received = launchReceptionBudget(notCancelled, 1)
      .receive()
      .then(() => swapped);
    await deadlinePassed.promise;
    await setImmediate();
    swapping.resolve();

    expect(await received).toBe(true);
  });

  it("on launch cancel stops the cycle's new swaps and its own wait at once", async () => {
    let deadline: AbortSignal | undefined;
    const cycleStarted = Promise.withResolvers<void>();
    const fetching = Promise.withResolvers<void>();
    setReceptionCycle(async (_, signal) => {
      deadline = signal;
      cycleStarted.resolve();
      await fetching.promise;
      return BLOCKED;
    });
    const cancel = new AbortController();

    const received = launchReceptionBudget(cancel.signal, 60_000).receive();
    await cycleStarted.promise;
    cancel.abort();

    expect(await received).toEqual({ kind: "skipped" });
    expect(deadline?.aborted).toBe(true);
    fetching.resolve();
  });

  it("skips the launch step without a sync server", async () => {
    const ran: string[] = [];
    setReceptionCycle(async (trigger) => {
      ran.push(trigger);
      return BLOCKED;
    });
    storeState.syncServerUrl = null;

    await launchReceptionBudget(notCancelled, 1).receive();

    expect(ran).toEqual([]);
    storeState.syncServerUrl = "https://sync.example.com";
  });

  it("runs the launch step without a sync server while next-match skins are on", async () => {
    const ran: string[] = [];
    setReceptionCycle(async (trigger) => {
      ran.push(trigger);
      return BLOCKED;
    });
    storeState.syncServerUrl = null;
    storeState.hotSwapEnabled = true;

    const outcome = await launchReceptionBudget(notCancelled, 60_000).receive();

    expect(ran).toEqual(["launch"]);
    expect(outcome).toEqual({ kind: "none" });
    storeState.syncServerUrl = "https://sync.example.com";
    storeState.hotSwapEnabled = false;
  });

  it("hands the launch the skins its own cycle left to download, once that cycle finished in time", async () => {
    const result = { halted: false, failed: false, events: [] };
    const nextMatch = {
      skins: { ready: [], notDownloaded: [] },
      memberNames: new Map(),
      profileFolder: null,
    };
    setReceptionCycle(async () => ({
      kind: "applied",
      nextMatch,
      missing: [missingSkin],
      result,
    }));

    const budget = launchReceptionBudget(notCancelled, 60_000);
    expect(await budget.receive()).toEqual({ kind: "none" });
    expect(budget.missing()).toEqual([missingSkin]);

    setReceptionCycle(async () => BLOCKED);
    const blocked = launchReceptionBudget(notCancelled, 60_000);
    expect(await blocked.receive()).toEqual({ kind: "none" });
    expect(blocked.missing()).toEqual([]);
    setReceptionCycle(null);
  });
});
