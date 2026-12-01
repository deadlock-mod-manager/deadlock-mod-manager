import { beforeEach, describe, expect, it, jest, mock } from "bun:test";
import type { MatchmakingGuard } from "@/types/generated/MatchmakingGuard";
import type { SquadsOverlayOutcome } from "@/types/generated/SquadsOverlayOutcome";
import type { SquadsOverlaySkin } from "@/types/generated/SquadsOverlaySkin";
import { ModCategory } from "@/lib/constants";
import { type LocalMod, type ModFileTree, ModStatus } from "@/types/mods";
import { createProfileId, type ProfileVpkSnapshot } from "@/types/profiles";
import type { HotSwapSkin } from "./hot-swap-skins";

const applied: string[][] = [];
const hideoutApplied: string[][] = [];
let hideoutOutcome = async (): Promise<SquadsOverlayOutcome> => ({
  status: "applied",
});
const hiddenSent: string[][] = [];
const PROFILE = createProfileId("default");
let removals = 0;
let unavailable = new Set<string>();
let duringApply = () => {};
let removalFails = false;
let removalDeferred = false;
let duringRemoval = () => {};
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
let matchmaking: MatchmakingGuard | "unreadable" = "idle";

mock.module("@/lib/store", () => ({
  usePersistedStore: {
    getState: () => ({
      gamePath: "game",
      hotSwapEnabled: true,
      hotSwapMatchmakingGuard: guardOn,
      experimentalFeatures: { squads: true },
      activeProfileId: PROFILE,
      getActiveProfile: () => undefined,
      localMods: [
        ...["a", "b"].map((remoteId) => ({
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
mock.module("./next-match-commands", () => ({
  applySquadsOverlay: async (
    skins: SquadsOverlaySkin[],
    hidden: string[],
  ): Promise<SquadsOverlayOutcome> => {
    applied.push(skins.map((skin) => skin.modId));
    hiddenSent.push(hidden);
    duringApply();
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
  ): Promise<SquadsOverlayOutcome> => {
    hideoutApplied.push(skins.map((skin) => skin.modId));
    return hideoutOutcome();
  },
  getMatchmakingGuard: async (): Promise<MatchmakingGuard> => {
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
mock.module("@/hooks/use-unattended-mod-swap", () => ({
  // Like the real one: a download that was cleaned up resolves through the snapshot.
  silentFileTreeOrDisabled: async (
    _mod: LocalMod,
    snapshot: ProfileVpkSnapshot | undefined,
    friend: { chosen?: ModFileTree },
  ) => (snapshot ? (friend.chosen ?? silentTree) : null),
}));
const chosen = new Map<string, ModFileTree>();
mock.module("./reception", () => ({
  receptionSession: { chosen },
}));
mock.module("@/lib/tauri-commands", () => ({
  getProfileVpkSnapshot: async () => {
    if (snapshotFails) throw new Error("snapshot");
    return { manifest: undefined };
  },
}));

const {
  HIDEOUT_RETRY_MS,
  hideoutSettled,
  pauseNextMatch,
  removeNextMatchSkins,
  updateNextMatch,
  useHotSwapStatus,
} = await import("./hot-swap");
const { useSquadActivity } = await import("./squad-activity");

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
    hideoutOutcome = async () => ({ status: "applied" });
    hiddenSent.length = 0;
    removals = 0;
    unavailable = new Set();
    duringApply = () => {};
    removalFails = false;
    removalDeferred = false;
    duringRemoval = () => {};
    useSquadActivity.setState({ events: [] });
    useHotSwapStatus.setState({ status: null });
    silentTree = null;
    snapshotFails = false;
    guardOn = true;
    matchmaking = "idle";
  });

  it("keeps a cleaned-up download's skin when a cycle cannot read the profile", async () => {
    silentTree = { files: [{ name: "pak01_dir.vpk", is_selected: true }] };
    const cycle = () =>
      updateNextMatch(
        true,
        true,
        next([skin("Haze", "off-skin"), skin("Vindicta", "b")]),
      );

    await cycle();
    snapshotFails = true;
    await cycle();
    // The last cycle's status no longer describes what this one did.
    expect(useHotSwapStatus.getState().status).toEqual({ kind: "failed" });
    snapshotFails = false;
    await cycle();

    expect(applied).toEqual([
      ["off-skin", "b"],
      ["off-skin", "b"],
    ]);
  });

  it("copies a held hideout map as soon as a match frees it", async () => {
    jest.useFakeTimers();
    try {
      let held = true;
      hideoutOutcome = async () => ({ status: held ? "deferred" : "applied" });
      await updateNextMatch(true, true, next([skin("Haze", "a")]));
      await hideoutSettled();
      jest.advanceTimersByTime(HIDEOUT_RETRY_MS);
      await hideoutSettled();
      expect(hideoutApplied).toEqual([["a"], ["a"]]);

      held = false;
      jest.advanceTimersByTime(HIDEOUT_RETRY_MS);
      await hideoutSettled();
      jest.advanceTimersByTime(HIDEOUT_RETRY_MS);
      await hideoutSettled();

      expect(hideoutApplied).toEqual([["a"], ["a"], ["a"]]);
      expect(useHotSwapStatus.getState().status).toMatchObject({
        kind: "applied",
        hideoutPending: false,
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it("retries only the newest hideout set, and none after a removal", async () => {
    jest.useFakeTimers();
    try {
      hideoutOutcome = async () => ({ status: "deferred" });
      await updateNextMatch(true, true, next([skin("Haze", "a")]));
      await updateNextMatch(true, true, next([skin("Haze", "b")]));
      await hideoutSettled();
      jest.advanceTimersByTime(HIDEOUT_RETRY_MS);
      await hideoutSettled();
      expect(hideoutApplied).toEqual([["a"], ["b"], ["b"]]);

      await removeNextMatchSkins();
      jest.advanceTimersByTime(HIDEOUT_RETRY_MS);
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
    );
    await hideoutSettled();

    expect(hideoutApplied).toEqual([["a"]]);
    expect(useHotSwapStatus.getState().status).toMatchObject({
      kind: "applied",
      hideoutPending: false,
    });
  });

  it("says the hideout waits while the game holds it", async () => {
    hideoutOutcome = async () => ({ status: "deferred" });
    await updateNextMatch(true, true, next([skin("Haze", "a")]));
    await hideoutSettled();
    expect(useHotSwapStatus.getState().status).toMatchObject({
      kind: "applied",
      hideoutPending: true,
    });

    hideoutOutcome = async () => ({ status: "applied" });
    await updateNextMatch(true, true, next([skin("Haze", "a")]));
    await hideoutSettled();
    expect(useHotSwapStatus.getState().status).toMatchObject({
      kind: "applied",
      hideoutPending: false,
    });
  });

  it("says when the hideout's copy lacks disk space", async () => {
    hideoutOutcome = async () => ({
      status: "refused",
      reason: { kind: "lowDiskSpace", needed: 3, available: 1 },
    });

    await updateNextMatch(true, true, next([skin("Haze", "a")]));
    await hideoutSettled();

    expect(useHotSwapStatus.getState().status).toMatchObject({
      kind: "applied",
      heroes: ["Haze"],
      hideoutRefused: "lowDiskSpace",
    });

    hideoutOutcome = async () => ({ status: "applied" });
    await updateNextMatch(true, true, next([skin("Haze", "a")]));
    await hideoutSettled();
    expect(useHotSwapStatus.getState().status).toMatchObject({
      kind: "applied",
      hideoutRefused: undefined,
    });
  });

  it("keeps the next match's status when the hideout fails", async () => {
    hideoutOutcome = async () => {
      throw new Error("hideout");
    };

    await updateNextMatch(true, true, next([skin("Haze", "a")]));
    await hideoutSettled();

    expect(useHotSwapStatus.getState().status).toMatchObject({
      kind: "applied",
      heroes: ["Haze"],
      hideoutPending: false,
    });
  });

  it("takes the skins back out when a removal ran during the hideout's apply", async () => {
    hideoutOutcome = async () => {
      removals++;
      return { status: "applied" };
    };

    await updateNextMatch(true, true, next([skin("Haze", "a")]));
    await hideoutSettled();

    expect(removals).toBe(2);
    expect(useHotSwapStatus.getState().status).toBeNull();
  });

  it("shows the skin before the hideout's copy is done", async () => {
    // Settled from outside, whether or not the hideout's apply started yet.
    const hideout = Promise.withResolvers<SquadsOverlayOutcome>();
    hideoutOutcome = () => hideout.promise;

    await updateNextMatch(true, true, next([skin("Haze", "a")]));
    expect(useHotSwapStatus.getState().status).toMatchObject({
      kind: "applied",
      hideoutPending: true,
    });

    hideout.resolve({ status: "applied" });
    await hideoutSettled();
    expect(useHotSwapStatus.getState().status).toMatchObject({
      kind: "applied",
      hideoutPending: false,
    });
  });

  it("says skins come off later, not that a match runs, when a removal waits", async () => {
    removalDeferred = true;
    await removeNextMatchSkins();
    expect(useHotSwapStatus.getState().status).toEqual({ kind: "removing" });
  });

  it("leaves the hideout alone when no skin can show", async () => {
    unavailable = new Set(["a"]);
    await updateNextMatch(true, true, next([skin("Haze", "a")]));
    expect(hideoutApplied).toEqual([]);
  });

  it("says which skins wait for a download, even with none to show", async () => {
    await updateNextMatch(true, true, next([], [skin("Haze", "c")]));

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

    await updateNextMatch(true, true, next([skin("Haze", "a")]));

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
    await updateNextMatch(true, true, next([skin("Haze", "a")]));
    await updateNextMatch(
      true,
      true,
      next([skin("Haze", "a"), skin("Vindicta", "b")]),
    );

    expect(activity()).toEqual([
      "hotSwapApplied:Haze",
      "hotSwapApplied:Vindicta",
    ]);
  });

  it("hides the launch skin under a friend's skin", async () => {
    await updateNextMatch(
      true,
      true,
      next([skin("Haze", "a"), skin("Vindicta", "b")]),
    );

    expect({ applied, hiddenSent }).toEqual({
      applied: [["a", "b"]],
      hiddenSent: [["haze-launch"]],
    });
    expect(useHotSwapStatus.getState().status).toMatchObject({
      kind: "applied",
      heroes: ["Haze", "Vindicta"],
    });
  });

  it("leaves the next match alone while the cycle cannot tell", async () => {
    await updateNextMatch(true, true, null);

    expect({ applied, removals }).toEqual({ applied: [], removals: 0 });
  });

  it("removes instead of applying while the player is in matchmaking", async () => {
    matchmaking = "active";

    await updateNextMatch(true, true, next([skin("Haze", "a")]));
    await hideoutSettled();

    expect(applied).toEqual([]);
    expect(hideoutApplied).toEqual([]);
    expect(removals).toBe(1);
    expect(useHotSwapStatus.getState().status).toEqual({ kind: "paused" });
  });

  it("pauses when the console log cannot tell or cannot be read", async () => {
    for (const state of ["unknown", "unreadable"] as const) {
      matchmaking = state;
      await updateNextMatch(true, true, next([skin("Haze", "a")]));

      expect(applied).toEqual([]);
      expect(useHotSwapStatus.getState().status).toEqual({
        kind: "pausedNoLog",
      });
    }
  });

  it("tells a party member why the skins stay off", async () => {
    matchmaking = "member";

    await updateNextMatch(true, true, next([skin("Haze", "a")]));

    expect(applied).toEqual([]);
    expect(useHotSwapStatus.getState().status).toEqual({
      kind: "pausedMember",
    });
  });

  it("keeps an apply that finished during the pause's removal", async () => {
    const fresh = { kind: "applied" as const, heroes: ["Haze"], at: 1 };
    duringRemoval = () => useHotSwapStatus.setState({ status: fresh });

    await pauseNextMatch("matchmaking");
    expect(useHotSwapStatus.getState().status).toBe(fresh);

    duringRemoval = () => {};
    await pauseNextMatch("matchmaking");
    expect(useHotSwapStatus.getState().status).toEqual({ kind: "paused" });
  });

  it("stays paused over a removal the game makes wait", async () => {
    matchmaking = "active";
    removalDeferred = true;

    await updateNextMatch(true, true, next([skin("Haze", "a")]));

    expect(useHotSwapStatus.getState().status).toEqual({ kind: "paused" });
  });

  it("takes the skins back out when matchmaking starts during the apply", async () => {
    duringApply = () => {
      matchmaking = "active";
    };

    await updateNextMatch(true, true, next([skin("Haze", "a")]));
    await hideoutSettled();

    expect(applied).toEqual([["a"]]);
    expect(hideoutApplied).toEqual([]);
    expect(removals).toBe(1);
    expect(useHotSwapStatus.getState().status).toEqual({ kind: "paused" });
  });

  it("stops copying the hideout once matchmaking starts", async () => {
    jest.useFakeTimers();
    try {
      hideoutOutcome = async () => ({ status: "deferred" });
      await updateNextMatch(true, true, next([skin("Haze", "a")]));
      await hideoutSettled();
      expect(hideoutApplied).toEqual([["a"]]);

      matchmaking = "active";
      jest.advanceTimersByTime(HIDEOUT_RETRY_MS);
      await hideoutSettled();
      jest.advanceTimersByTime(HIDEOUT_RETRY_MS);
      await hideoutSettled();

      expect(hideoutApplied).toEqual([["a"]]);
      expect(useHotSwapStatus.getState().status).toEqual({ kind: "paused" });
    } finally {
      jest.useRealTimers();
    }
  });

  it("drops the paused status once the pause ends, even with nothing to apply", async () => {
    matchmaking = "active";
    await updateNextMatch(true, true, next([skin("Haze", "a")]));
    expect(useHotSwapStatus.getState().status).toEqual({ kind: "paused" });

    matchmaking = "idle";
    await updateNextMatch(true, true, null);

    expect(useHotSwapStatus.getState().status).toBeNull();
  });

  it("applies during matchmaking once the pause is turned off", async () => {
    guardOn = false;
    matchmaking = "active";

    await updateNextMatch(true, true, next([skin("Haze", "a")]));

    expect(applied).toEqual([["a"]]);
  });

  it("only removes once the option is off", async () => {
    await updateNextMatch(true, false, next([skin("Haze", "a")]));

    expect({ applied, removals }).toEqual({ applied: [], removals: 1 });
  });
});
