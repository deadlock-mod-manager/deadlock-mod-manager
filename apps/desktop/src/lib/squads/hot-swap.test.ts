import { beforeEach, describe, expect, it, jest, mock } from "bun:test";
import { setImmediate } from "node:timers/promises";
import type { MatchmakingState } from "@/types/generated/MatchmakingState";
import type { SquadsOverlayOutcome } from "@/types/generated/SquadsOverlayOutcome";
import type { SquadsOverlaySkin } from "@/types/generated/SquadsOverlaySkin";
import type { SquadsSwappableSkin } from "@/types/generated/SquadsSwappableSkin";
import { ModCategory } from "@/lib/constants";
import type { OwnSkinPick } from "@/lib/store/slices/next-match-skins";
import { type LocalMod, type ModFileTree, ModStatus } from "@/types/mods";
import { createProfileId } from "@/types/profiles";
import type { HotSwapStatus } from "./hot-swap";
import type { HotSwapSkin } from "./hot-swap-skins";

mock.module("@tauri-apps/plugin-os", () => ({ platform: () => "windows" }));
const applied: string[][] = [];
const hideoutApplied: string[][] = [];
const hideoutCards: boolean[] = [];
let nativeCardsOn = false;
const sandboxApplied: string[][] = [];
let hideoutOutcome = async (): Promise<SquadsOverlayOutcome> => ({
  status: "applied",
});
const queried: string[][] = [];
const hiddenSent: string[][] = [];
let ownSkinPicks: OwnSkinPick[] = [];
const PROFILE = createProfileId("default");
let removals = 0;
let unavailable = new Set<string>();
let duringApply = () => {};
let startRefusal: "tooLarge" | null = null;
let removalFails = false;
let removalDeferred = false;
let duringRemoval = () => {};
let unmounted = false;
let silentTree: { files: { name: string; is_selected: boolean }[] } | null =
  null;
let snapshotFails = false;
let guardOn = true;
const VARIANTS = {
  files: ["red_dir.vpk", "blue_dir.vpk"].map((name) => ({
    name,
    path: name,
    size: 1,
    is_selected: true,
    archive_name: "mina.zip",
  })),
  total_files: 2,
  has_multiple_files: true,
};
let matchmaking: MatchmakingState | "unreadable" = "idle";

mock.module("@/lib/store", () => ({
  usePersistedStore: {
    getState: () => ({
      gamePath: "game",
      hotSwapEnabled: true,
      hotSwapMatchmakingGuard: guardOn,
      squadsNativeCards: nativeCardsOn,
      experimentalFeatures: { squads: true },
      activeProfileId: PROFILE,
      ownSkinPicks,
      getActiveProfile: () => undefined,
      localMods: [
        ...["a", "b", "own-haze"].map((remoteId) => ({
          remoteId,
          status: ModStatus.Installed,
        })),
        {
          remoteId: "haze-launch",
          name: "Haze launch skin",
          heroOverride: "Haze",
          category: ModCategory.SKINS,
          status: ModStatus.Installed,
        },
        { remoteId: "off-skin", status: ModStatus.Downloaded },
        {
          remoteId: "critical",
          status: ModStatus.Downloaded,
          usesCriticalPaths: true,
        },
        {
          remoteId: "variants",
          status: ModStatus.Downloaded,
          installedFileTree: VARIANTS,
        },
      ],
    }),
  },
}));
const launchOnlyCalls: {
  skins: string[];
  hidden: string[];
  nativeCards: boolean;
}[] = [];
mock.module("./next-match-commands", () => ({
  applySquadsOverlay: async (
    skins: SquadsOverlaySkin[],
    hidden: string[],
  ): Promise<SquadsOverlayOutcome> => {
    applied.push(skins.map((skin) => skin.modId));
    hiddenSent.push(hidden);
    duringApply();
    if (startRefusal) {
      return { status: "refused", reason: { kind: startRefusal } };
    }
    const missing = skins.find((skin) => unavailable.has(skin.modId));
    return missing
      ? {
          status: "refused",
          reason: { kind: "missingSkin", modId: missing.modId },
        }
      : { status: "applied" };
  },
  applyHideoutOverlay: async (
    skins: SquadsOverlaySkin[],
    _hidden: string[],
    nativeCards: boolean,
  ): Promise<SquadsOverlayOutcome> => {
    hideoutApplied.push(skins.map((skin) => skin.modId));
    hideoutCards.push(nativeCards);
    return hideoutOutcome();
  },
  getSquadsLaunchOnly: async (
    skins: SquadsOverlaySkin[],
    hidden: string[],
    nativeCards: boolean,
  ): Promise<null> => {
    launchOnlyCalls.push({
      skins: skins.map((skin) => skin.modId),
      hidden,
      nativeCards,
    });
    return null;
  },
  applySandboxOverlay: async (
    skins: SquadsOverlaySkin[],
  ): Promise<SquadsOverlayOutcome> => {
    sandboxApplied.push(skins.map((skin) => skin.modId));
    return { status: "applied" };
  },
  getSquadsSwappableSkins: async (
    skins: SquadsOverlaySkin[],
  ): Promise<SquadsSwappableSkin[] | null> => {
    queried.push(skins.map((skin) => skin.modId));
    if (unmounted) return null;
    return skins.map((skin) => ({ modId: skin.modId, source: "mounted" }));
  },
  getMatchmakingGuard: async (): Promise<MatchmakingState> => {
    if (matchmaking === "unreadable") throw new Error("console log");
    return matchmaking;
  },
  removalCount: () => removals,
  removeSquadsOverlays: async (): Promise<SquadsOverlayOutcome | null> => {
    removals++;
    duringRemoval();
    if (removalFails) return null;
    return { status: removalDeferred ? "deferred" : "removed" };
  },
}));
mock.module("@/lib/mods/read-mod-file-tree", () => ({
  readModFileTree: async () => {
    throw new Error("cleaned up");
  },
}));
const chosen = new Map<string, ModFileTree>();
mock.module("./squad-skin-tree", () => ({
  // Like the real one: a download that was cleaned up resolves through the snapshot, and the user's pick wins.
  squadSkinResolver: () => {
    const snapshot = async () =>
      snapshotFails ? undefined : { manifest: undefined };
    return {
      snapshot,
      resolveSquadSkinTree: async (mod: LocalMod) =>
        (await snapshot()) ? (chosen.get(mod.remoteId) ?? silentTree) : null,
    };
  },
}));

const {
  HELD_MAP_RETRY_MS,
  hideoutSettled,
  ownSkinSourcesWhileClosed,
  pauseNextMatch,
  pickLaunchOnly,
  removeNextMatchSkins,
  settlePreviousSkinSession,
  sandboxSettled,
  swappableOwnSkins,
  updateNextMatch,
  useHotSwapStatus,
  useOverlayPicks,
} = await import("./hot-swap");
const { useSquadActivity } = await import("./squad-activity");
const { resetSkinSession } = await import("./reception");
const { useSkinBench } = await import("./skin-bench");

const bench = (hero: string | null) => ({
  source: "C:/build/haze.vpk",
  hero,
  revision: 1,
  error: null,
});

const PAUSED: HotSwapStatus = { kind: "paused", reason: "matchmaking" };

const skin = (heroKey: string, remoteId: string): HotSwapSkin => ({
  heroKey,
  memberId: `${remoteId}-friend`,
  mod: { remoteId, submissionType: "mod" },
});

const next = (ready: HotSwapSkin[], notDownloaded: HotSwapSkin[] = []) => ({
  skins: { ready, notDownloaded },
  memberNames: new Map<string, string>(),
  profileFolder: null,
});

const activity = () =>
  useSquadActivity
    .getState()
    .events.map((event) => `${event.kind}:${event.heroKey}`)
    .sort();

describe("updateNextMatch", () => {
  beforeEach(() => {
    applied.length = 0;
    hideoutApplied.length = 0;
    hideoutCards.length = 0;
    nativeCardsOn = false;
    sandboxApplied.length = 0;
    useSkinBench.setState({ bench: null, sandbox: null });
    hideoutOutcome = async () => ({ status: "applied" });
    hiddenSent.length = 0;
    ownSkinPicks = [];
    removals = 0;
    unavailable = new Set();
    duringApply = () => {};
    startRefusal = null;
    removalFails = false;
    removalDeferred = false;
    duringRemoval = () => {};
    useSquadActivity.setState({ events: [] });
    useHotSwapStatus.setState({ status: null });
    useOverlayPicks.setState({ picks: {} });
    silentTree = null;
    snapshotFails = false;
    guardOn = true;
    matchmaking = "idle";
  });

  it("keeps a cleaned-up download's pick when a cycle cannot read the profile", async () => {
    ownSkinPicks = [
      { profileId: PROFILE, heroKey: "Haze", remoteId: "off-skin" },
    ];
    silentTree = { files: [{ name: "pak01_dir.vpk", is_selected: true }] };
    const cycle = () =>
      updateNextMatch(true, true, next([skin("Vindicta", "b")]), false);

    await cycle();
    snapshotFails = true;
    await cycle();
    // The last cycle's status no longer describes what this one did.
    expect(useHotSwapStatus.getState().status).toEqual({ kind: "failed" });
    snapshotFails = false;
    await cycle();

    expect(applied).toEqual([
      ["b", "off-skin"],
      ["b", "off-skin"],
    ]);
  });

  it("copies a held hideout map as soon as a match frees it", async () => {
    jest.useFakeTimers();
    try {
      let held = true;
      hideoutOutcome = async () => ({ status: held ? "deferred" : "applied" });
      await updateNextMatch(true, true, next([skin("Haze", "a")]), false);
      await hideoutSettled();
      jest.advanceTimersByTime(HELD_MAP_RETRY_MS);
      await hideoutSettled();
      expect(hideoutApplied).toEqual([["a"], ["a"]]);

      held = false;
      jest.advanceTimersByTime(HELD_MAP_RETRY_MS);
      await hideoutSettled();
      jest.advanceTimersByTime(HELD_MAP_RETRY_MS);
      await hideoutSettled();

      expect(hideoutApplied).toEqual([["a"], ["a"], ["a"]]);
      expect(useHotSwapStatus.getState().status).toMatchObject({
        kind: "applied",
        hideout: { kind: "ready" },
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it("retries the hideout with the card setting of the moment", async () => {
    jest.useFakeTimers();
    try {
      nativeCardsOn = true;
      hideoutOutcome = async () => ({ status: "deferred" });
      await updateNextMatch(true, true, next([skin("Haze", "a")]), false);
      await hideoutSettled();
      nativeCardsOn = false;
      jest.advanceTimersByTime(HELD_MAP_RETRY_MS);
      await hideoutSettled();

      expect(hideoutCards).toEqual([true, false]);
    } finally {
      jest.useRealTimers();
    }
  });

  it("retries only the newest hideout set, and none after a removal", async () => {
    jest.useFakeTimers();
    try {
      hideoutOutcome = async () => ({ status: "deferred" });
      await updateNextMatch(true, true, next([skin("Haze", "a")]), false);
      await updateNextMatch(true, true, next([skin("Haze", "b")]), false);
      await hideoutSettled();
      jest.advanceTimersByTime(HELD_MAP_RETRY_MS);
      await hideoutSettled();
      expect(hideoutApplied).toEqual([["a"], ["b"], ["b"]]);

      await removeNextMatchSkins();
      jest.advanceTimersByTime(HELD_MAP_RETRY_MS);
      await hideoutSettled();
      expect(hideoutApplied).toEqual([["a"], ["b"], ["b"]]);
    } finally {
      jest.useRealTimers();
    }
  });

  it("drops a skin the profile cannot provide and shows the others", async () => {
    unavailable = new Set(["b"]);

    await updateNextMatch(
      true,
      true,
      next([skin("Haze", "a"), skin("Vindicta", "b")]),
      false,
    );

    expect(applied).toEqual([["a", "b"], ["a"]]);
    expect(useHotSwapStatus.getState().status).toMatchObject({
      kind: "applied",
      heroes: ["Haze"],
    });
    expect(activity()).toEqual([
      "hotSwapApplied:Haze",
      "hotSwapSkinWaits:Vindicta",
    ]);
  });

  it("puts the skins the next match shows in the hideout too", async () => {
    unavailable = new Set(["b"]);

    await updateNextMatch(
      true,
      true,
      next([skin("Haze", "a"), skin("Vindicta", "b")]),
      false,
    );
    await hideoutSettled();

    expect(hideoutApplied).toEqual([["a"]]);
    expect(useHotSwapStatus.getState().status).toMatchObject({
      kind: "applied",
      hideout: { kind: "ready" },
    });
  });

  it("says the hideout waits while the game holds it", async () => {
    hideoutOutcome = async () => ({ status: "deferred" });
    await updateNextMatch(true, true, next([skin("Haze", "a")]), false);
    await hideoutSettled();
    expect(useHotSwapStatus.getState().status).toMatchObject({
      kind: "applied",
      hideout: { kind: "pending" },
    });

    hideoutOutcome = async () => ({ status: "applied" });
    await updateNextMatch(true, true, next([skin("Haze", "a")]), false);
    await hideoutSettled();
    expect(useHotSwapStatus.getState().status).toMatchObject({
      kind: "applied",
      hideout: { kind: "ready" },
    });
  });

  it("says when the hideout's copy lacks disk space", async () => {
    hideoutOutcome = async () => ({
      status: "refused",
      reason: { kind: "lowDiskSpace", needed: 3, available: 1 },
    });

    await updateNextMatch(true, true, next([skin("Haze", "a")]), false);
    await hideoutSettled();

    expect(useHotSwapStatus.getState().status).toMatchObject({
      kind: "applied",
      heroes: ["Haze"],
      hideout: { kind: "refusal", reason: "lowDiskSpace" },
    });

    hideoutOutcome = async () => ({ status: "applied" });
    await updateNextMatch(true, true, next([skin("Haze", "a")]), false);
    await hideoutSettled();
    expect(useHotSwapStatus.getState().status).toMatchObject({
      kind: "applied",
      hideout: { kind: "ready" },
    });
  });

  it("keeps the next match's status when the hideout fails", async () => {
    hideoutOutcome = async () => {
      throw new Error("hideout");
    };

    await updateNextMatch(true, true, next([skin("Haze", "a")]), false);
    await hideoutSettled();

    expect(useHotSwapStatus.getState().status).toMatchObject({
      kind: "applied",
      heroes: ["Haze"],
      hideout: { kind: "ready" },
    });
  });

  it("takes the skins back out when a removal ran during the hideout's apply", async () => {
    hideoutOutcome = async () => {
      removals++;
      return { status: "applied" };
    };

    await updateNextMatch(true, true, next([skin("Haze", "a")]), false);
    await hideoutSettled();

    expect(removals).toBe(2);
    expect(useHotSwapStatus.getState().status).toBeNull();
  });

  it("shows the pick before the hideout's copy is done", async () => {
    // Settled from outside, whether or not the hideout's apply started yet.
    const hideout = Promise.withResolvers<SquadsOverlayOutcome>();
    hideoutOutcome = () => hideout.promise;

    await updateNextMatch(true, true, next([skin("Haze", "a")]), false);
    expect(useHotSwapStatus.getState().status).toMatchObject({
      kind: "applied",
      hideout: { kind: "pending" },
    });

    hideout.resolve({ status: "applied" });
    await hideoutSettled();
    expect(useHotSwapStatus.getState().status).toMatchObject({
      kind: "applied",
      hideout: { kind: "ready" },
    });
  });

  it("keeps local picks when a mixed hideout write finishes after sign-out", async () => {
    const started = Promise.withResolvers<void>();
    const hideout = Promise.withResolvers<SquadsOverlayOutcome>();
    hideoutOutcome = () => {
      started.resolve();
      return hideout.promise;
    };
    ownSkinPicks = [
      { profileId: PROFILE, heroKey: "Haze", remoteId: "own-haze" },
    ];
    await updateNextMatch(true, true, next([skin("Vindicta", "b")]), false);
    await started.promise;
    await resetSkinSession();
    const local = settlePreviousSkinSession().then(() =>
      updateNextMatch(true, true, null, false),
    );
    await setImmediate();
    hideout.resolve({ status: "applied" });
    await local;
    await hideoutSettled();
    expect(applied).toEqual([["b", "own-haze"], ["own-haze"]]);
    expect(hideoutApplied).toEqual(applied);
    expect(useOverlayPicks.getState().picks.start?.get("Haze")).toBe(
      "own-haze",
    );
  });

  it("removes a mixed overlay on sign-out even when the profile cannot be read", async () => {
    ownSkinPicks = [
      { profileId: PROFILE, heroKey: "Haze", remoteId: "own-haze" },
    ];
    await updateNextMatch(true, true, next([skin("Vindicta", "b")]), false);
    await hideoutSettled();
    await resetSkinSession();
    snapshotFails = true;
    await settlePreviousSkinSession();
    await updateNextMatch(true, true, next([]), false);
    expect(removals).toBe(1);
    expect(useOverlayPicks.getState().picks).toEqual({});

    snapshotFails = false;
    await updateNextMatch(true, true, null, false);
    expect(applied).toEqual([["b", "own-haze"], ["own-haze"]]);
  });

  it("says skins come off later, not that a match runs, when a removal waits", async () => {
    removalDeferred = true;
    await removeNextMatchSkins();
    expect(useHotSwapStatus.getState().status).toEqual({ kind: "removing" });
  });

  it("leaves the hideout alone when no skin can show", async () => {
    unavailable = new Set(["a"]);
    await updateNextMatch(true, true, next([skin("Haze", "a")]), false);
    expect(hideoutApplied).toEqual([]);
  });

  it("says which skins wait for a download, even with none to show", async () => {
    await updateNextMatch(true, true, next([], [skin("Haze", "c")]), false);

    expect({ applied, removals, activity: activity() }).toEqual({
      applied: [],
      removals: 1,
      activity: ["hotSwapNeedsDownload:Haze"],
    });
    expect(useHotSwapStatus.getState().status).toEqual({
      kind: "needsDownload",
    });
  });

  it("shows nothing rather than an empty set when every skin is missing", async () => {
    unavailable = new Set(["a", "b"]);

    await updateNextMatch(
      true,
      true,
      next([skin("Haze", "a"), skin("Vindicta", "b")]),
      false,
    );

    expect({ applied, removals, activity: activity() }).toEqual({
      applied: [["a", "b"], ["b"]],
      removals: 1,
      activity: ["hotSwapSkinWaits:Haze", "hotSwapSkinWaits:Vindicta"],
    });
    expect(useHotSwapStatus.getState().status).toEqual({ kind: "nothing" });
  });

  it("takes its skins back out when a removal ran during the apply", async () => {
    duringApply = () => {
      removals++;
    };

    await updateNextMatch(true, true, next([skin("Haze", "a")]), false);

    expect({ applied, removals, activity: activity() }).toEqual({
      applied: [["a"]],
      removals: 2,
      activity: [],
    });
    expect(useHotSwapStatus.getState().status).toBeNull();
  });

  it("keeps the deferred installs waiting while a removal fails", async () => {
    removalFails = true;

    expect(await removeNextMatchSkins()).toBe(false);
    expect(useHotSwapStatus.getState().status).toEqual({ kind: "failed" });
  });

  it("announces a skin once across rebuilds", async () => {
    await updateNextMatch(true, true, next([skin("Haze", "a")]), false);
    await updateNextMatch(
      true,
      true,
      next([skin("Haze", "a"), skin("Vindicta", "b")]),
      false,
    );

    expect(activity()).toEqual([
      "hotSwapApplied:Haze",
      "hotSwapApplied:Vindicta",
    ]);
  });

  it("shows an own pick over a friend's skin and hides the launch skin", async () => {
    ownSkinPicks = [
      { profileId: PROFILE, heroKey: "Haze", remoteId: "own-haze" },
    ];

    await updateNextMatch(
      true,
      true,
      next([skin("Haze", "a"), skin("Vindicta", "b")]),
      false,
    );

    expect({ applied, hiddenSent }).toEqual({
      applied: [["own-haze", "b"]],
      hiddenSent: [["haze-launch"]],
    });
    expect(useHotSwapStatus.getState().status).toMatchObject({
      kind: "applied",
      heroes: ["Haze", "Vindicta"],
    });
  });

  it("builds the sandbox only for a bench with a hero", async () => {
    ownSkinPicks = [
      { profileId: PROFILE, heroKey: "Haze", remoteId: "own-haze" },
    ];
    await updateNextMatch(true, true, next([]), false);
    useSkinBench.setState({ bench: bench(null) });
    await updateNextMatch(true, true, next([]), false);
    await sandboxSettled();

    expect(applied).toEqual([["own-haze"], ["own-haze"]]);
    expect(sandboxApplied).toEqual([]);
  });

  it("leaves the bench out while the cycle is blocked", async () => {
    useSkinBench.setState({ bench: bench("Haze") });
    await updateNextMatch(true, true, next([skin("Vindicta", "b")]), true);
    await sandboxSettled();

    expect({ applied, sandboxApplied }).toEqual({
      applied: [["b"]],
      sandboxApplied: [],
    });
  });

  it("wears the bench's build over the own pick for its hero, in the sandbox too", async () => {
    ownSkinPicks = [
      { profileId: PROFILE, heroKey: "Haze", remoteId: "own-haze" },
    ];
    useSkinBench.setState({ bench: bench("Haze") });

    await updateNextMatch(true, true, next([skin("Vindicta", "b")]), false);
    await hideoutSettled();
    await sandboxSettled();

    expect({ applied, hiddenSent, hideoutApplied, sandboxApplied }).toEqual({
      applied: [["b", "skin-bench"]],
      hiddenSent: [["haze-launch"]],
      hideoutApplied: [["b", "skin-bench"]],
      sandboxApplied: [["b", "skin-bench"]],
    });
    expect(useSkinBench.getState().sandbox).toEqual({ kind: "ready" });
  });

  it("puts the picks back in the sandbox once the bench stops, until a removal", async () => {
    ownSkinPicks = [
      { profileId: PROFILE, heroKey: "Haze", remoteId: "own-haze" },
    ];
    useSkinBench.setState({ bench: bench("Haze") });
    await updateNextMatch(true, true, next([]), false);
    await sandboxSettled();
    removalDeferred = true;
    expect(await pauseNextMatch("matchmaking")).toBe(false);
    useSkinBench.setState({ bench: null });
    removalDeferred = false;
    await updateNextMatch(true, true, next([]), false);
    await sandboxSettled();
    expect(sandboxApplied).toEqual([["skin-bench"], ["own-haze"]]);

    expect(await removeNextMatchSkins()).toBe(true);
    await updateNextMatch(true, true, next([]), false);
    await sandboxSettled();
    expect(sandboxApplied).toEqual([["skin-bench"], ["own-haze"]]);
  });

  it("takes a stopped bench's build out even when the cycle cannot tell the friend skins", async () => {
    useSkinBench.setState({ bench: bench("Haze") });
    await updateNextMatch(true, true, next([]), false);
    await hideoutSettled();
    await sandboxSettled();
    expect(applied).toEqual([["skin-bench"]]);
    useSkinBench.setState({ bench: null });

    await updateNextMatch(true, true, null, false);
    expect(removals).toBe(1);
    await updateNextMatch(true, true, null, false);
    expect(removals).toBe(1);
  });

  it("tells the bench why its build did not go in", async () => {
    useSkinBench.setState({ bench: bench("Haze") });
    startRefusal = "tooLarge";
    await updateNextMatch(true, true, next([]), false);
    await sandboxSettled();

    expect(sandboxApplied).toEqual([]);
    expect(useSkinBench.getState().sandbox).toEqual({
      kind: "refused",
      reason: "tooLarge",
    });
  });

  it("remembers the own picks each written map shows until a removal", async () => {
    ownSkinPicks = [
      { profileId: PROFILE, heroKey: "Haze", remoteId: "own-haze" },
    ];
    const held = () =>
      Object.fromEntries(
        Object.entries(useOverlayPicks.getState().picks).map(([map, picks]) => [
          map,
          [...(picks ?? [])],
        ]),
      );

    hideoutOutcome = async () => ({ status: "deferred" });
    await updateNextMatch(
      true,
      true,
      next([skin("Haze", "a"), skin("Vindicta", "b")]),
      false,
    );
    await hideoutSettled();
    expect(held()).toEqual({ start: [["Haze", "own-haze"]] });

    hideoutOutcome = async () => ({ status: "applied" });
    await updateNextMatch(true, true, next([]), false);
    await hideoutSettled();
    expect(held()).toEqual({
      start: [["Haze", "own-haze"]],
      dlHideout: [["Haze", "own-haze"]],
    });

    expect(await removeNextMatchSkins()).toBe(true);
    expect(held()).toEqual({});
  });

  it("builds a default-look pick, which shows no skin, instead of removing", async () => {
    ownSkinPicks = [{ profileId: PROFILE, heroKey: "Haze", remoteId: null }];

    await updateNextMatch(true, true, next([]), false);

    expect({ applied, hiddenSent, removals }).toEqual({
      applied: [[]],
      hiddenSent: [["haze-launch"]],
      removals: 0,
    });
  });

  it("applies own picks alone when no cycle has told the friend skins yet", async () => {
    // The query loads a fresh copy of the module, in which no cycle has run.
    const freshPath = "./hot-swap?no-cycle-yet";
    const fresh: typeof import("./hot-swap") = await import(freshPath);
    ownSkinPicks = [
      { profileId: PROFILE, heroKey: "Haze", remoteId: "own-haze" },
    ];

    await fresh.updateNextMatch(true, true, null, false);

    expect(applied).toEqual([["own-haze"]]);
  });

  it("applies and undoes the last own pick alongside cached friend skins offline", async () => {
    await updateNextMatch(true, true, next([skin("Vindicta", "b")]), false);
    ownSkinPicks = [
      { profileId: PROFILE, heroKey: "Haze", remoteId: "own-haze" },
    ];

    await updateNextMatch(true, true, null, false);
    await hideoutSettled();

    expect(applied).toEqual([["b"], ["b", "own-haze"]]);

    ownSkinPicks = [];
    await updateNextMatch(true, true, null, true);
    expect(applied).toHaveLength(2);
    await updateNextMatch(true, true, null, false);
    await hideoutSettled();
    expect(applied).toEqual([["b"], ["b", "own-haze"], ["b"]]);
    expect(hideoutApplied.at(-1)).toEqual(["b"]);
    expect(useOverlayPicks.getState().picks.start?.size).toBe(0);
  });

  it("leaves the next match alone while the cycle is blocked or no pick waits", async () => {
    await updateNextMatch(true, true, null, false);
    ownSkinPicks = [
      { profileId: PROFILE, heroKey: "Haze", remoteId: "own-haze" },
    ];
    await updateNextMatch(true, true, null, true);

    expect({ applied, removals }).toEqual({ applied: [], removals: 0 });
  });

  it("leaves the friend skins shown while none are known since a removal", async () => {
    await updateNextMatch(true, true, next([skin("Vindicta", "b")]), false);
    removals++;
    ownSkinPicks = [
      { profileId: PROFILE, heroKey: "Haze", remoteId: "own-haze" },
    ];

    await updateNextMatch(true, true, null, false);

    expect({ applied, removals }).toEqual({ applied: [["b"]], removals: 1 });
  });

  it("retries undoing the only pick offline when the game holds the overlay", async () => {
    await updateNextMatch(true, true, next([]), false);
    ownSkinPicks = [
      { profileId: PROFILE, heroKey: "Haze", remoteId: "own-haze" },
    ];

    await updateNextMatch(true, true, null, false);

    expect({ applied, removals }).toEqual({
      applied: [["own-haze"]],
      removals: 1,
    });

    await hideoutSettled();
    ownSkinPicks = [];
    removalDeferred = true;
    await updateNextMatch(true, true, null, false);
    expect(useHotSwapStatus.getState().status?.kind).toBe("removing");
    removalDeferred = false;
    await updateNextMatch(true, true, null, false);
    expect(useOverlayPicks.getState().picks).toEqual({});
    expect(removals).toBe(3);
  });

  it("ignores picks of another profile", async () => {
    ownSkinPicks = [
      {
        profileId: createProfileId("other"),
        heroKey: "Haze",
        remoteId: "own-haze",
      },
    ];

    await updateNextMatch(true, true, next([skin("Vindicta", "b")]), false);

    expect(applied).toEqual([["b"]]);
  });

  it("removes instead of applying while the player is in matchmaking", async () => {
    matchmaking = "active";

    await updateNextMatch(true, true, next([skin("Haze", "a")]), false);
    await hideoutSettled();

    expect(applied).toEqual([]);
    expect(hideoutApplied).toEqual([]);
    expect(removals).toBe(1);
    expect(useHotSwapStatus.getState().status).toEqual(PAUSED);
  });

  it("pauses when the console log cannot tell or cannot be read", async () => {
    for (const state of ["unknown", "unreadable"] as const) {
      matchmaking = state;
      await updateNextMatch(true, true, next([skin("Haze", "a")]), false);

      expect(applied).toEqual([]);
      expect(useHotSwapStatus.getState().status).toEqual({
        kind: "paused",
        reason: "noConsoleLog",
      });
    }
  });

  it("keeps an apply that finished during the pause's removal", async () => {
    const fresh: HotSwapStatus = {
      kind: "applied",
      heroes: ["Haze"],
      at: 1,
      hideout: { kind: "ready" },
    };
    duringRemoval = () => useHotSwapStatus.setState({ status: fresh });

    await pauseNextMatch("matchmaking");
    expect(useHotSwapStatus.getState().status).toBe(fresh);

    duringRemoval = () => {};
    await pauseNextMatch("matchmaking");
    expect(useHotSwapStatus.getState().status).toEqual(PAUSED);
  });

  it("stays paused over a removal the game makes wait", async () => {
    matchmaking = "active";
    removalDeferred = true;

    await updateNextMatch(true, true, next([skin("Haze", "a")]), false);

    expect(useHotSwapStatus.getState().status).toEqual(PAUSED);
  });

  it("takes the skins back out when matchmaking starts during the apply", async () => {
    duringApply = () => {
      matchmaking = "active";
    };

    await updateNextMatch(true, true, next([skin("Haze", "a")]), false);
    await hideoutSettled();

    expect(applied).toEqual([["a"]]);
    expect(hideoutApplied).toEqual([]);
    expect(removals).toBe(1);
    expect(useHotSwapStatus.getState().status).toEqual(PAUSED);
  });

  it("stops copying the hideout once matchmaking starts", async () => {
    jest.useFakeTimers();
    try {
      hideoutOutcome = async () => ({ status: "deferred" });
      await updateNextMatch(true, true, next([skin("Haze", "a")]), false);
      await hideoutSettled();
      expect(hideoutApplied).toEqual([["a"]]);

      matchmaking = "active";
      jest.advanceTimersByTime(HELD_MAP_RETRY_MS);
      await hideoutSettled();
      jest.advanceTimersByTime(HELD_MAP_RETRY_MS);
      await hideoutSettled();

      expect(hideoutApplied).toEqual([["a"]]);
      expect(useHotSwapStatus.getState().status).toEqual(PAUSED);
    } finally {
      jest.useRealTimers();
    }
  });

  it("drops the paused status once the pause ends, even with nothing to apply", async () => {
    matchmaking = "active";
    await updateNextMatch(true, true, next([skin("Haze", "a")]), false);
    expect(useHotSwapStatus.getState().status).toEqual(PAUSED);

    matchmaking = "idle";
    await updateNextMatch(true, true, null, false);

    expect(useHotSwapStatus.getState().status).toBeNull();
  });

  it("applies during matchmaking once the pause is turned off", async () => {
    guardOn = false;
    matchmaking = "active";

    await updateNextMatch(true, true, next([skin("Haze", "a")]), false);

    expect(applied).toEqual([["a"]]);
  });

  it("only removes once the option is off", async () => {
    await updateNextMatch(true, false, next([skin("Haze", "a")]), false);

    expect({ applied, removals }).toEqual({ applied: [], removals: 1 });
  });
});

describe("swappableOwnSkins", () => {
  it("asks only about skins an apply could read and marks the rest unavailable", async () => {
    queried.length = 0;

    const sources = await swappableOwnSkins(["a", "not-in-library"]);

    expect({ queried, sources: [...(sources ?? [])] }).toEqual({
      queried: [["a"]],
      sources: [
        ["a", { source: "mounted" }],
        ["not-in-library", { source: "unavailable", reason: "missing" }],
      ],
    });
  });

  it("reads a skin with several versions once the user chose one", async () => {
    queried.length = 0;
    chosen.set("variants", VARIANTS);

    const sources = await swappableOwnSkins(["variants"]);
    chosen.clear();

    expect({ queried, sources: [...(sources ?? [])] }).toEqual({
      queried: [["variants"]],
      sources: [["variants", { source: "mounted" }]],
    });
  });

  it("says when the game mounted no profile", async () => {
    unmounted = true;

    expect(await swappableOwnSkins(["a"])).toBeNull();
    unmounted = false;
  });
});

describe("pickLaunchOnly", () => {
  it("asks about the pick shown over the launch skin it hides", async () => {
    launchOnlyCalls.length = 0;

    await pickLaunchOnly("Haze", "own-haze", ["haze-launch"], true);

    expect(launchOnlyCalls).toEqual([
      { skins: ["own-haze"], hidden: ["haze-launch"], nativeCards: true },
    ]);
  });

  it("asks about the default look hiding the launch skin", async () => {
    launchOnlyCalls.length = 0;

    await pickLaunchOnly("Haze", null, ["haze-launch"], false);

    expect(launchOnlyCalls).toEqual([
      { skins: [], hidden: ["haze-launch"], nativeCards: false },
    ]);
  });

  it("asks nothing when the pick is the only launch skin", async () => {
    launchOnlyCalls.length = 0;

    expect(
      await pickLaunchOnly("Haze", "haze-launch", ["haze-launch"], false),
    ).toBeNull();
    expect(launchOnlyCalls).toEqual([]);
  });
});

describe("ownSkinSourcesWhileClosed", () => {
  it("wears installed skins and offers the others only when they go on without asking", async () => {
    const sources = (ids: string[]) =>
      ownSkinSourcesWhileClosed(ids).then((found) => [...found]);

    expect(
      await sources([
        "a",
        "off-skin",
        "not-in-library",
        "critical",
        "variants",
      ]),
    ).toEqual([
      ["a", { source: "mounted" }],
      ["off-skin", { source: "unavailable", reason: "missing" }],
      ["not-in-library", { source: "unavailable", reason: "missing" }],
      ["critical", { source: "unavailable", reason: "criticalPaths" }],
      [
        "variants",
        { source: "unavailable", reason: "chooseVersion", tree: VARIANTS },
      ],
    ]);

    silentTree = { files: [{ name: "pak01_dir.vpk", is_selected: true }] };
    expect(await sources(["off-skin"])).toEqual([
      ["off-skin", { source: "profile" }],
    ]);
    silentTree = null;
  });
});
