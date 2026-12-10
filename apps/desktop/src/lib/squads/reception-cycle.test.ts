import { beforeEach, describe, expect, it, mock } from "bun:test";
import type { CatalogSyncStatusDto } from "@/types/generated/CatalogSyncStatusDto";
import { createProfileId } from "@/types/profiles";
import { ModStatus } from "@/types/mods";
import type { NextMatchSkins } from "./hot-swap";
import type { ProvenanceRecord } from "./provenance";

const swapCalls: string[] = [];
const loginChecks: string[] = [];
const steps: string[] = [];
let squadsOn = true;
let gameRunning = false;
let removalWorks = true;
let isSwitching = false;
let friendSkinRecords: ProvenanceRecord[] = [];
const nextMatches: (NextMatchSkins | null)[] = [];

const swap = {
  uninstallMod: async () => {
    swapCalls.push("uninstall");
    return true;
  },
  installMod: async () => {
    swapCalls.push("install");
    return true;
  },
};

mock.module("@/lib/store", () => ({
  usePersistedStore: {
    getState: () => ({
      bisectSession: null,
      isSwitching,
      syncServerUrl: "https://sync.example",
      experimentalFeatures: { squads: squadsOn },
      friendSkinRecords,
      activeProfileId: createProfileId("default"),
      getActiveProfile: () => undefined,
      dismissedFriendSkins: {},
      keepOwnSkinHeroes: [],
      profiles: {},
      localMods: friendSkinRecords.map((record) => ({
        remoteId: record.placedRemoteId,
        status: ModStatus.Installed,
      })),
      hotSwapEnabled: true,
    }),
  },
}));
mock.module("@/lib/store/storage", () => ({
  storageReady: async () => ({ ok: true }),
  flushPendingWrites: async () => true,
}));
mock.module("@/lib/tauri-commands", () => ({
  isGameRunning: async () => gameRunning,
  getProfileVpkSnapshot: async () => ({ manifest: undefined }),
}));
mock.module("@deadlock-mods/ui/components/sonner", () => ({
  toast: { warning: () => {}, dismiss: () => {} },
}));
mock.module("@/lib/i18n", () => ({ default: { t: (key: string) => key } }));
mock.module("@/hooks/use-download", () => ({ queueModDownload: () => {} }));
mock.module("@/lib/sync/use-sync-auth", () => ({
  syncLoginStatusQuery: (origin: string) => ({
    queryKey: ["sync-login", origin],
    queryFn: async () => {
      loginChecks.push(origin);
      return { signedIn: false, steamId: null };
    },
  }),
}));
mock.module("./use-squads", () => ({
  SQUADS_POLL_INTERVAL_MS: 60_000,
  squadsQuery: (origin: string) => ({
    queryKey: ["squads", origin],
    queryFn: async () => [],
  }),
}));
mock.module("./hot-swap", () => ({
  NO_FRIEND_SKINS: { skins: { ready: [], notDownloaded: [] } },
  removeNextMatchSkins: async () => {
    steps.push("remove next-match skins");
    return removalWorks;
  },
  updateNextMatch: async (
    running: boolean,
    enabled: boolean,
    next: NextMatchSkins | null,
    blocked: boolean,
  ) => {
    nextMatches.push(next);
    steps.push(
      `next match: running=${running} on=${enabled} known=${next !== null} blocked=${blocked}`,
    );
  },
}));
mock.module("./squads-hud-library", () => ({
  cleanUpSquadsHud: async () => {
    steps.push("clean up icon HUD");
  },
}));
mock.module("./own-skin-picks", () => ({
  applyOwnSkinPicks: async (
    _swap: typeof swap,
    mayChangeFiles: () => boolean,
  ) => {
    steps.push(`own picks: may change files=${mayChangeFiles()}`);
  },
  releaseHeldOffers: () => {},
}));

let catalogStatus: Pick<CatalogSyncStatusDto, "available" | "lastFullSyncAt"> =
  { available: true, lastFullSyncAt: null };
mock.module("@/lib/gamebanana-catalog", () => ({
  CATALOG_QUERY_DEFAULTS: {},
  getGameBananaCatalogDownloads: async () => ({ downloads: [], count: 0 }),
  inspectGameBananaCatalog: async () => catalogStatus,
  queryGameBananaCatalog: async ({ favorites }: { favorites: string[] }) => ({
    items: favorites
      .filter((remoteId) => remoteId === "listed")
      .map((remoteId) => ({ remoteId })),
  }),
}));

const { lookUpCatalog, receptionCycle, squadDownloadOptions } =
  await import("./reception-cycle");
const { requestReception, setReceptionCycle } = await import("./reception");
const { listProposals, useSquadProposals } = await import("./proposals");

const offer = {
  profileId: createProfileId("default"),
  memberId: "friend",
  memberName: "Friend",
  heroKey: "Haze",
  remoteId: "42",
  modName: "Skin",
  replacesOwnSkin: false,
};

const listed = () =>
  [...useSquadProposals.getState().proposals.values()].filter(
    (proposal) => proposal.listed,
  );

describe("receptionCycle", () => {
  beforeEach(() => {
    swapCalls.length = 0;
    loginChecks.length = 0;
    steps.length = 0;
    squadsOn = true;
    gameRunning = false;
    removalWorks = true;
    isSwitching = false;
    friendSkinRecords = [];
    nextMatches.length = 0;
    listProposals([offer]);
  });

  it("asks the server nothing and drops its questions while the Squads switch is off", async () => {
    squadsOn = false;

    await receptionCycle("poll", undefined, swap);

    expect(loginChecks).toEqual([]);
    expect(listed()).toEqual([]);
    expect(swapCalls).toEqual([]);
  });

  it("puts nothing on and keeps no question once the server says the user is signed out", async () => {
    await receptionCycle("poll", undefined, swap);

    expect(loginChecks).toEqual(["https://sync.example"]);
    expect(listed()).toEqual([]);
    expect(swapCalls).toEqual([]);
  });

  it("marks a friend's skin download so an offer nobody accepts can be taken back out", () => {
    expect(squadDownloadOptions([], "profile", false)).toMatchObject({
      forSquad: true,
      profileFolder: "profile",
    });
  });

  it("after the game closes, removes the next-match file, then puts on the picks, then plans", async () => {
    await receptionCycle("gameClosed", undefined, swap);

    expect(steps).toEqual([
      "clean up icon HUD",
      "remove next-match skins",
      "own picks: may change files=true",
      "next match: running=false on=true known=true blocked=false",
    ]);
  });

  it("keeps the picks and plans nothing while the next-match file cannot be removed", async () => {
    removalWorks = false;

    await receptionCycle("gameClosed", undefined, swap);

    expect(steps).toEqual(["clean up icon HUD", "remove next-match skins"]);
    expect(loginChecks).toEqual([]);
  });

  it("leaves the picks for the next match while the game runs", async () => {
    gameRunning = true;

    await receptionCycle("change", undefined, swap);

    expect(steps).toEqual([
      "clean up icon HUD",
      "next match: running=true on=true known=true blocked=false",
    ]);
  });

  it("tells a blocked cycle's picks to wait and leaves the next match as it is", async () => {
    gameRunning = true;
    isSwitching = true;

    await receptionCycle("change", undefined, swap);

    expect(steps).toEqual([
      "clean up icon HUD",
      "next match: running=true on=true known=false blocked=true",
    ]);
  });

  it("keeps next-match skins on with the Squads switch off, without a friend's skin it once placed", async () => {
    gameRunning = true;
    squadsOn = false;
    friendSkinRecords = [
      {
        profileId: createProfileId("default"),
        heroKey: "Haze",
        memberId: "friend",
        placedRemoteId: "42",
        displacedRemoteIds: [],
        state: "settled",
      },
    ];

    await receptionCycle("change", undefined, swap);

    expect(steps.at(-1)).toBe(
      "next match: running=true on=true known=true blocked=false",
    );
    expect(nextMatches.at(-1)?.skins).toEqual({ ready: [], notDownloaded: [] });
  });

  it("plans again once a download started while the game runs lands, so it can show from a later match", async () => {
    const cycles: string[] = [];
    setReceptionCycle(async (trigger) => {
      cycles.push(trigger);
      return { kind: "blocked" };
    });
    const midGame = squadDownloadOptions([], "profile", true);
    const closed = squadDownloadOptions([], "profile", false);

    expect([midGame.forSquad, closed.forSquad]).toEqual([true, true]);
    expect(closed.onComplete).toBeUndefined();
    midGame.onComplete?.();
    await requestReception("poll");
    expect(cycles).toEqual(["change"]);
    setReceptionCycle(null);
  });
});

describe("lookUpCatalog", () => {
  it("reads a catalog that never finished a full sync, marked incomplete", async () => {
    catalogStatus = { available: true, lastFullSyncAt: null };

    const lookup = await lookUpCatalog(["listed", "absent"]);

    expect(lookup?.complete).toBe(false);
    expect([...(lookup?.mods.keys() ?? [])]).toEqual(["listed"]);
  });

  it("marks the lookup complete once a full sync finished", async () => {
    catalogStatus = { available: true, lastFullSyncAt: 1_764_547_200 };

    expect((await lookUpCatalog(["listed"]))?.complete).toBe(true);
  });
});
