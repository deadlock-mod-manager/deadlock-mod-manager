import { beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import * as tauriCore from "@tauri-apps/api/core";
import { ModStatus } from "@/types/mods";
import { createProfileId } from "@/types/profiles";
import { SortType } from "@/lib/constants";
import type { ProvenanceRecord } from "@/lib/squads/provenance";
import type { ProxyConfig } from "./slices/network";
import type {
  ModsFilters,
  AudioQuickFilter,
  MapQuickFilter,
  CrosshairFilters,
} from "./slices/ui";

const memory = new Map<string, string>();
const noop = () => undefined;
let writeGate: Promise<void> = Promise.resolve();

mock.module("@tauri-apps/plugin-store", () => ({
  getStore: async () => ({
    get: async (k: string) => memory.get(k),
    set: async (k: string, v: string) => {
      await writeGate;
      memory.set(k, v);
    },
    delete: async (k: string) => {
      memory.delete(k);
    },
    save: async () => undefined,
  }),
}));

const createLoggerMockExports = () => {
  const make = (): Record<string, unknown> => {
    const obj: Record<string, unknown> = {};
    obj.withMetadata = () => make();
    obj.withError = () => make();
    obj.warn = noop;
    obj.error = noop;
    obj.info = noop;
    obj.debug = noop;
    obj.trace = noop;
    return obj;
  };
  return { createLogger: () => make(), default: make() };
};

mock.module("@/lib/logger", createLoggerMockExports);
mock.module(
  new URL("../logger.ts", import.meta.url).href,
  createLoggerMockExports,
);

mock.module("@/lib/api-client", () => ({
  BASE_URL: "http://test.local",
  getMod: async () => null,
}));

mock.module("@/lib/mods/local-metadata", () => ({
  readLocalModMetadata: () => {
    throw new Error("Store hydration must not read local mod metadata");
  },
}));

// Stub Tauri IPC. The store imports through to slices that import @tauri-apps/api/core.
mock.module("@tauri-apps/api/core", () => ({
  ...tauriCore,
  invoke: async () => undefined,
}));

mock.module("@tauri-apps/plugin-log", () => ({
  debug: () => {},
  error: () => {},
  info: () => {},
  trace: () => {},
  warn: () => {},
}));

// Stub the plugins module: real implementation calls `import.meta.glob` which
// only Vite understands (bun returns undefined). The slice only uses
// getPlugins() inside the `setEnabledPlugin` action, never during hydration.
mock.module("@/lib/plugins", () => ({
  getPlugins: () => [],
}));

// Production-shaped state fragment (anonymized) representing a real user
// currently on schema version 15. We only seed the fields relevant to the
// idempotent migration assertions below.
const seededState = {
  localMods: [
    { id: "mod_a", remoteId: "1", name: "A", status: "downloaded" },
    { id: "mod_b", remoteId: "2", name: "B", status: "installed" },
  ],
  defaultSort: "last updated",
  profiles: {
    default: {
      id: "default",
      name: "Default Profile",
      description: "The default mod profile",
      createdAt: "2026-04-20T20:20:29.826Z",
      lastUsed: "2026-04-20T20:20:29.826Z",
      enabledMods: {
        "1": { remoteId: "1", enabled: true, lastModified: "2026-04-20" },
      },
      isDefault: true,
      folderName: null,
      mods: [
        { id: "mod_a", remoteId: "1", name: "A", status: "downloaded" },
        { id: "mod_b", remoteId: "2", name: "B", status: "installed" },
      ],
    },
  },
  activeProfileId: "default",
  gamePath: "V:\\SteamLibrary\\steamapps\\common\\Deadlock",
  settings: {},
  nsfwSettings: {
    hideNSFW: false,
    blurStrength: 16,
    showLikelyNSFW: false,
    rememberPerItemOverrides: true,
    disableBlur: false,
  },
  telemetrySettings: { analyticsEnabled: false, hasSeenTelemetryPrompt: false },
  perItemNSFWOverrides: {},
  ingestToolEnabled: true,
  autoUpdateEnabled: true,
  crosshairsEnabled: true,
  enabledPlugins: {},
  backupMode: "always" as const,
  maxBackupCount: 5,
  fileserverPreference: "default" as const,
  audioVolume: 50,
  modsFilters: {
    selectedCategories: [],
    selectedHeroes: [],
    audioQuickFilter: "off",
    mapQuickFilter: "off",
    hideNSFW: false,
    hideOutdated: false,
    currentSort: SortType.DOWNLOADS,
    timePeriod: "all time",
    filterMode: "include",
    searchQuery: "",
  } satisfies Omit<
    ModsFilters,
    | "contentType"
    | "updatedFilter"
    | "addedFilter"
    | "showFavoritesOnly"
    | "nsfwOnly"
    | "selectedCategoryKeys"
  > & {
    audioQuickFilter: AudioQuickFilter;
    mapQuickFilter: MapQuickFilter;
    timePeriod: string;
  },
  crosshairFilters: {
    selectedHeroes: [],
    selectedTags: [],
    currentSort: SortType.LAST_UPDATED,
    filterMode: "include",
    searchQuery: "",
  } satisfies CrosshairFilters,
  hasCompletedOnboarding: true,
  pluginSettings: {},
  scrollPositions: { "/mods": 0 },
  activeCrosshair: null,
  activeCrosshairHistory: [],
  stagedServers: {},
  lastServerJoin: null,
  proxyConfig: {
    enabled: false,
    protocol: "http",
    host: "",
    port: 8080,
    authEnabled: false,
    username: "",
    password: "",
    noProxy: "",
  } satisfies ProxyConfig,
};

const seedFromVersion = (version: number, state: unknown) => {
  memory.clear();
  memory.set("local-config", JSON.stringify({ state, version }));
};

const importStoreFreshly = async () => {
  // Reset the storage module's gate. The store module itself is reused across
  // tests because zustand's `persist.rehydrate()` rebuilds in-memory state on
  // each call from the seeded backing store, so we don't need to re-evaluate.
  const storageModule = await import("./storage");
  storageModule["__resetForTests"]();
  const { usePersistedStore, getPersistedStore } = await import("./index");
  return { usePersistedStore, getPersistedStore, storageModule };
};

describe("persisted store integration with real production fixture", () => {
  beforeEach(() => {
    memory.clear();
  });

  it("keeps local Wardrobe opt-in and pending picks across restarts without Squads", async () => {
    const { getPersistedStore, storageModule } = await importStoreFreshly();
    const store = getPersistedStore(storageModule.default);
    await store.persist.rehydrate();
    const state = store.getState();
    expect(state.hotSwapEnabled).toBe(false);
    expect(state.squadsIconHud).toBe(false);
    expect(state.hotSwapMatchmakingGuard).toBe(true);

    const pick = {
      profileId: state.activeProfileId,
      heroKey: "Haze",
      remoteId: "1",
    };
    state.setHotSwapEnabled(true);
    state.setSquadsIconHud(true);
    state.setOwnSkinPick(pick);
    await storageModule.flushPendingWrites();
    const restored = getPersistedStore(storageModule.default);
    await restored.persist.rehydrate();
    expect(restored.getState()).toMatchObject({
      experimentalFeatures: { squads: false },
      hotSwapEnabled: true,
      squadsIconHud: true,
      ownSkinPicks: [pick],
    });
    restored.getState().setHotSwapEnabled(false);
    await storageModule.flushPendingWrites();
    await store.persist.rehydrate();
    expect(store.getState().ownSkinPicks).toEqual([]);
    expect(store.getState().squadsIconHud).toBe(true);
  });

  it("drops the old developer switch when restoring a saved library", async () => {
    seedFromVersion(52, {
      developerMode: true,
      localMods: seededState.localMods,
    });
    const { usePersistedStore } = await importStoreFreshly();
    await usePersistedStore.persist.rehydrate();
    const state = usePersistedStore.getState();
    expect(state).not.toHaveProperty("developerMode");
    expect(state.localMods).toHaveLength(seededState.localMods.length);
  });

  it("discards malformed builder grants without resetting the rest of the library", async () => {
    seedFromVersion(51, {
      localMods: seededState.localMods,
      builderGrants: [
        { id: "deadlockforge", origins: "https://deadlockforge.net" },
      ],
    });
    const { usePersistedStore } = await importStoreFreshly();
    await usePersistedStore.persist.rehydrate();
    const state = usePersistedStore.getState();
    expect(state.builderGrants).toEqual([]);
    expect(state.localMods).toHaveLength(seededState.localMods.length);
  });

  it("upgrades older profiles and persists groups through the production merge and storage pipeline", async () => {
    seedFromVersion(15, seededState);
    const { usePersistedStore } = await importStoreFreshly();
    await usePersistedStore.persist.rehydrate();
    const profileId = createProfileId("default");
    expect(usePersistedStore.getState().profiles[profileId].modGroups).toEqual(
      [],
    );
    const before = usePersistedStore.getState();
    expect(before.createModGroup(profileId, "Cosmetics")).not.toBeNull();
    const groupId =
      usePersistedStore.getState().profiles[profileId].modGroups?.[0].id;
    if (!groupId) throw new Error("Group creation failed");
    usePersistedStore.getState().assignModsToGroup(profileId, ["1"], groupId);
    usePersistedStore.getState().setModGroupsCollapsed(profileId, true);
    const { flushPendingWrites } = await import("./storage");
    await flushPendingWrites();
    await usePersistedStore.persist.rehydrate();
    const restored = usePersistedStore.getState();
    expect(restored.profiles[profileId].modGroups).toEqual([
      { id: groupId, name: "Cosmetics", modIds: ["1"], collapsed: true },
    ]);
    expect(restored.localMods).toEqual(before.localMods);
    expect(restored.profiles[profileId].enabledMods).toEqual(
      before.profiles[profileId].enabledMods,
    );
    expect(restored.proxyConfig).toEqual(before.proxyConfig);
  });

  it("has a squad skin record in the state file once flushPendingWrites says so", async () => {
    seedFromVersion(15, seededState);
    const { usePersistedStore } = await importStoreFreshly();
    await usePersistedStore.persist.rehydrate();
    const record: ProvenanceRecord = {
      profileId: createProfileId("default"),
      heroKey: "Haze",
      memberId: "76561198000000001",
      placedRemoteId: "100",
      displacedRemoteIds: ["2"],
      state: "pending",
    };

    const { flushPendingWrites } = await import("./storage");
    const slowDisk = Promise.withResolvers<void>();
    writeGate = slowDisk.promise;

    usePersistedStore.getState().saveFriendSkinRecord(record);
    let onDisk: string | undefined;
    const confirmed = flushPendingWrites().then((saved) => {
      onDisk = memory.get("local-config");
      return saved;
    });
    slowDisk.resolve();
    writeGate = Promise.resolve();

    expect(await confirmed).toBe(true);
    expect(onDisk).toContain(JSON.stringify(record));
  });

  it("defaults update badges on for existing users and persists their choice", async () => {
    seedFromVersion(15, seededState);
    const { usePersistedStore } = await importStoreFreshly();
    await usePersistedStore.persist.rehydrate();
    expect(usePersistedStore.getState().showModUpdateBadges).toBe(true);
    usePersistedStore.getState().setShowModUpdateBadges(false);
    const { flushPendingWrites } = await import("./storage");
    await flushPendingWrites();
    await usePersistedStore.persist.rehydrate();
    expect(usePersistedStore.getState().showModUpdateBadges).toBe(false);
    usePersistedStore.getState().setShowModUpdateBadges(true);
  });

  it("keeps segmented downloads off for existing users and persists their choice", async () => {
    seedFromVersion(15, seededState);
    const { usePersistedStore } = await importStoreFreshly();
    await usePersistedStore.persist.rehydrate();
    expect(usePersistedStore.getState().segmentedDownloads).toBe(false);
    const { flushPendingWrites } = await import("./storage");
    for (const enabled of [true, false]) {
      usePersistedStore.getState().setSegmentedDownloads(enabled);
      await flushPendingWrites();
      await usePersistedStore.persist.rehydrate();
      expect(usePersistedStore.getState().segmentedDownloads).toBe(enabled);
    }
  });

  it("upgrading from v15 with populated state preserves all user-set settings", async () => {
    seedFromVersion(15, seededState);
    const { usePersistedStore } = await importStoreFreshly();
    await usePersistedStore.persist.rehydrate();

    const s = usePersistedStore.getState();

    // Every field that the buggy unconditional-assign migration steps would
    // have clobbered on the upgrade from v15 -> v18 must survive.
    expect(s.proxyConfig).toEqual(seededState.proxyConfig);
    expect(s.fileserverPreference).toBe(seededState.fileserverPreference);
    expect(s.nsfwSettings).toEqual(seededState.nsfwSettings);
    const {
      audioQuickFilter: _audioQuickFilter,
      mapQuickFilter: _mapQuickFilter,
      timePeriod: _timePeriod,
      ...seededModsFilters
    } = seededState.modsFilters;
    expect(s.modsFilters).toEqual({
      ...seededModsFilters,
      selectedCategoryKeys: [],
      contentType: "mod",
      showFavoritesOnly: false,
      nsfwOnly: false,
      updatedFilter: { period: "any", from: "", to: "" },
      addedFilter: { period: "any", from: "", to: "" },
    });
    expect(s.crosshairFilters).toEqual(seededState.crosshairFilters);
    expect(s).not.toHaveProperty("linuxGpuOptimization");
    expect(s.backupMode).toBe(seededState.backupMode);
    expect(s.maxBackupCount).toBe(seededState.maxBackupCount);
    expect(s.gamePath).toBe(seededState.gamePath);

    // Local mod and profile mod arrays survive the migration with their length.
    expect(s.localMods.length).toBe(seededState.localMods.length);
    const profile = s.profiles[createProfileId("default")];
    expect(profile).toBeDefined();
    expect(profile?.mods.length).toBe(seededState.profiles.default.mods.length);
  });

  it("deep merge picks up new defaults inside opted-in nested objects (proxyConfig)", async () => {
    // Simulate a persisted state that was written before `noProxy` existed.
    const partialProxy = { ...seededState.proxyConfig } as Record<
      string,
      unknown
    >;
    delete partialProxy.noProxy;
    seedFromVersion(19, {
      ...seededState,
      proxyConfig: partialProxy,
    });

    const { usePersistedStore } = await importStoreFreshly();
    await usePersistedStore.persist.rehydrate();

    const merged = usePersistedStore.getState().proxyConfig;
    // Existing seeded fields are preserved.
    expect(merged.enabled).toBe(false);
    expect(merged.protocol).toBe("http");
    // Missing field picks up its default.
    expect(merged.noProxy).toBe("");
  });

  it("malformed state.profiles does not nuke other persisted keys", async () => {
    seedFromVersion(18, {
      ...seededState,
      profiles: "not-an-object", // intentionally corrupt
    });

    const { usePersistedStore } = await importStoreFreshly();
    await usePersistedStore.persist.rehydrate();

    const s = usePersistedStore.getState();
    expect(s.gamePath).toBe(seededState.gamePath);
    expect(s.crosshairsEnabled).toBe(true);
    expect(s.proxyConfig).toEqual(seededState.proxyConfig);
    // profiles falls back to whatever the merge produces; either the corrupt
    // value (if shallow) or default. Either way, the rest of state survives,
    // which is the bug we are fixing.
  });

  it("v18->v19 step adds heroParserIntervalSeconds without touching other fields", async () => {
    seedFromVersion(18, seededState);
    const { usePersistedStore } = await importStoreFreshly();
    await usePersistedStore.persist.rehydrate();

    const s = usePersistedStore.getState() as unknown as Record<
      string,
      unknown
    >;
    expect(s.heroParserIntervalSeconds).toBe(30);
    expect(s.proxyConfig).toEqual(seededState.proxyConfig);
  });

  it("v22->v23 step adds telemetrySettings for users who lack it", async () => {
    const stateWithoutTelemetry = { ...seededState } as Record<string, unknown>;
    delete stateWithoutTelemetry.telemetrySettings;
    seedFromVersion(22, stateWithoutTelemetry);

    const { usePersistedStore } = await importStoreFreshly();
    await usePersistedStore.persist.rehydrate();

    const s = usePersistedStore.getState();
    expect(s.telemetrySettings).toEqual({
      analyticsEnabled: false,
      hasSeenTelemetryPrompt: false,
    });
  });

  it("v22->v23 step preserves existing telemetrySettings", async () => {
    const stateWithTelemetry = {
      ...seededState,
      telemetrySettings: {
        analyticsEnabled: true,
        hasSeenTelemetryPrompt: true,
      },
    };
    seedFromVersion(22, stateWithTelemetry);

    const { usePersistedStore } = await importStoreFreshly();
    await usePersistedStore.persist.rehydrate();

    const s = usePersistedStore.getState();
    expect(s.telemetrySettings).toEqual({
      analyticsEnabled: true,
      hasSeenTelemetryPrompt: true,
    });
  });
});

describe("V1 active profile upgrade", () => {
  it("keeps three installed mods when enabling a fourth after hydration", async () => {
    const localMods = ["1", "2", "3", "4"].map((remoteId, index) =>
      Object.assign({}, seededState.localMods[0], {
        id: `mod_${remoteId}`,
        remoteId,
        status: index < 3 ? ModStatus.Installed : ModStatus.Downloaded,
        installedVpks: index < 3 ? [`pak0${remoteId}_dir.vpk`] : [],
      }),
    );
    const inactive = {
      ...seededState.profiles.default,
      id: "secondary",
      mods: [],
    };
    seedFromVersion(25, {
      ...seededState,
      localMods,
      profiles: {
        default: {
          ...seededState.profiles.default,
          mods: localMods.map((mod, index) =>
            Object.assign({}, mod, {
              status: index < 3 ? "downloaded" : "downloading",
              installedVpks: [],
            }),
          ),
        },
        secondary: inactive,
      },
    });
    const { usePersistedStore } = await importStoreFreshly();
    await usePersistedStore.persist.rehydrate();
    const state = usePersistedStore.getState();
    expect(state.profiles[createProfileId("default")].mods).toEqual(
      state.localMods,
    );
    state.setModStatus("4", ModStatus.Installing);
    expect(usePersistedStore.getState().localMods[3].status).toBe(
      ModStatus.Installing,
    );
    state.setInstalledVpks("4", ["pak04_dir.vpk"]);
    state.setModStatus("4", ModStatus.Installed);
    const after = usePersistedStore.getState();
    expect(after.localMods.map((mod) => mod.status)).toEqual([
      ModStatus.Installed,
      ModStatus.Installed,
      ModStatus.Installed,
      ModStatus.Installed,
    ]);
    expect(
      after.localMods
        .slice(0, 3)
        .map(({ remoteId, status, installedVpks }) => ({
          remoteId,
          status,
          installedVpks,
        })),
    ).toEqual(
      localMods.slice(0, 3).map(({ remoteId, status, installedVpks }) => ({
        remoteId,
        status,
        installedVpks,
      })),
    );
    expect(after.profiles[createProfileId("default")].mods).toEqual(
      after.localMods,
    );
    expect(after.profiles[createProfileId("secondary")].mods).toEqual([]);
  });
});

describe("failed saves", () => {
  it("retries once anything changes, even state that is not saved", async () => {
    const { LATEST_VERSION } = await import("./migrate");
    seedFromVersion(LATEST_VERSION, seededState);
    const { getPersistedStore, storageModule } = await importStoreFreshly();
    const store = getPersistedStore(storageModule.default);
    await store.persist.rehydrate();
    await storageModule.flushPendingWrites();

    writeGate = Promise.reject(new Error("The state file is locked"));
    writeGate.catch(noop);
    store.setState({ closeToTray: true });
    expect(await storageModule.flushPendingWrites()).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 0));

    writeGate = Promise.resolve();
    store.setState({ isSwitching: true });
    expect(await storageModule.flushPendingWrites()).toBe(true);

    const restored = getPersistedStore(storageModule.default);
    await restored.persist.rehydrate();
    expect(restored.getState().closeToTray).toBe(true);
  });
});

describe("missing active profile", () => {
  const library = ["1", "2"].map((remoteId) =>
    Object.assign({}, seededState.localMods[0], {
      id: `mod_${remoteId}`,
      remoteId,
      status: ModStatus.Downloading,
    }),
  );
  const otherProfile = {
    ...seededState.profiles.default,
    id: "profile_2",
    isDefault: false,
    folderName: "profile_2_other",
    mods: [],
  };

  it("keeps a failed Default switch across restarts without keeping the sync locked", async () => {
    const { LATEST_VERSION } = await import("./migrate");
    seedFromVersion(LATEST_VERSION, seededState);
    const { getPersistedStore, storageModule } = await importStoreFreshly();
    const store = getPersistedStore(storageModule.default);
    await store.persist.rehydrate();
    expect(store.getState().pendingDefaultProfileSwitch).toBe(false);
    store.setState({
      pendingDefaultProfileSwitch: true,
      isSyncingProfiles: true,
      isSwitching: true,
    });
    await storageModule.flushPendingWrites();

    const restored = getPersistedStore(storageModule.default);
    await restored.persist.rehydrate();
    expect(restored.getState()).toMatchObject({
      pendingDefaultProfileSwitch: true,
      isSyncingProfiles: false,
      isSwitching: false,
    });
  });

  it("hands the visible library to the default profile so status writes land", async () => {
    const { LATEST_VERSION } = await import("./migrate");
    seedFromVersion(LATEST_VERSION, {
      ...seededState,
      localMods: library,
      profiles: {
        default: seededState.profiles.default,
        profile_2: otherProfile,
      },
      activeProfileId: "profile_deleted",
    });
    const { usePersistedStore } = await importStoreFreshly();
    await usePersistedStore.persist.rehydrate();

    const state = usePersistedStore.getState();
    expect(state.activeProfileId).toBe(createProfileId("default"));
    expect(state.profiles[createProfileId("default")].mods).toEqual(
      state.localMods,
    );
    expect(state.profiles[createProfileId("profile_2")].mods).toEqual([]);

    state.setModStatus("1", ModStatus.FailedToDownload);
    expect(usePersistedStore.getState().localMods[0].status).toBe(
      ModStatus.FailedToDownload,
    );
  });

  it("recreates the default profile when it is gone as well", async () => {
    const { LATEST_VERSION } = await import("./migrate");
    seedFromVersion(LATEST_VERSION, {
      ...seededState,
      localMods: library,
      profiles: { profile_2: otherProfile },
      activeProfileId: "profile_deleted",
    });
    const { usePersistedStore } = await importStoreFreshly();
    await usePersistedStore.persist.rehydrate();

    const state = usePersistedStore.getState();
    const defaultProfile = state.profiles[createProfileId("default")];
    expect(state.activeProfileId).toBe(createProfileId("default"));
    expect(defaultProfile.isDefault).toBe(true);
    expect(defaultProfile.mods).toEqual(state.localMods);
    expect(state.profiles[createProfileId("profile_2")]).toBeDefined();
  });
});

describe("NSFW choice reset", () => {
  it("clears show and hide choices while preserving global NSFW settings", async () => {
    seedFromVersion(15, seededState);
    const { usePersistedStore } = await importStoreFreshly();
    await usePersistedStore.persist.rehydrate();
    const settings = usePersistedStore.getState().nsfwSettings;
    usePersistedStore.getState().setPerItemNSFWOverride("653713", true);
    usePersistedStore.getState().setPerItemNSFWOverride("another-mod", false);

    usePersistedStore.getState().clearPerItemNSFWOverrides();

    expect(usePersistedStore.getState().perItemNSFWOverrides).toEqual({});
    expect(
      usePersistedStore.getState().getPerItemNSFWOverride("653713"),
    ).toBeUndefined();
    expect(usePersistedStore.getState().nsfwSettings).toEqual(settings);
    await usePersistedStore.persist.rehydrate();
    expect(usePersistedStore.getState().perItemNSFWOverrides).toEqual({});
  });
});

describe("store hydration and hot reload", () => {
  beforeEach(() => {
    seedFromVersion(15, seededState);
  });

  it("keeps the original bytes when saved state cannot be parsed", async () => {
    const { getPersistedStore, storageModule } = await importStoreFreshly();
    const store = getPersistedStore(storageModule.default);
    await store.persist.rehydrate();
    memory.set("local-config", '{"state":');
    await store.persist.rehydrate();
    store.getState().setShowModUpdateBadges(false);
    await storageModule.flushPendingWrites();
    expect(memory.get("local-config")).toBe('{"state":');
  });

  it("does not save defaults after a second store fails to read", async () => {
    const { getPersistedStore, storageModule } = await importStoreFreshly();
    const storage = storageModule.default;
    await getPersistedStore(storage).persist.rehydrate();
    const before = memory.get("local-config");
    const next = getPersistedStore(storage);
    const read = spyOn(memory, "get").mockImplementation(() => {
      throw new Error("unavailable");
    });
    try {
      await next.persist.rehydrate();
    } finally {
      read.mockRestore();
    }
    next.getState().setShowModUpdateBadges(false);
    await storageModule.flushPendingWrites();
    expect(memory.get("local-config")).toBe(before);
  });

  it("keeps hydrated mods and saves edits when only the store reloads", async () => {
    const { getPersistedStore, storageModule } = await importStoreFreshly();
    const data = {};
    const store = getPersistedStore(storageModule.default, data);
    await store.persist.rehydrate();

    const reloaded = getPersistedStore(storageModule.default, data);
    expect(reloaded.getState().localMods).toHaveLength(
      seededState.localMods.length,
    );
    reloaded.getState().setShowModUpdateBadges(false);
    await storageModule.flushPendingWrites();
    expect(memory.get("local-config")).toContain('"showModUpdateBadges":false');
  });

  it("reads and flushes through the new adapter when storage also reloads", async () => {
    const { getPersistedStore, storageModule } = await importStoreFreshly();
    const data = {};
    const previous = { ...storageModule.default, getItem: () => null };
    await getPersistedStore(previous, data).persist.rehydrate();

    const reloaded = getPersistedStore(storageModule.default, data);
    await reloaded.persist.rehydrate();
    expect(reloaded.getState().localMods).toHaveLength(
      seededState.localMods.length,
    );
    expect(await storageModule.storageReady()).toEqual({ ok: true });
    expect(await storageModule.flushPendingWrites()).toBe(true);
  });

  it("keeps the state file when a store instance that never hydrated changes", async () => {
    const { usePersistedStore, getPersistedStore, storageModule } =
      await importStoreFreshly();
    await usePersistedStore.persist.rehydrate();
    const { flushPendingWrites } = storageModule;
    expect(await flushPendingWrites()).toBe(true);
    const onDisk = memory.get("local-config");

    const reloaded = getPersistedStore(storageModule.default);
    reloaded.getState().setShowModUpdateBadges(false);
    reloaded.persist.clearStorage();
    await flushPendingWrites();

    expect(memory.get("local-config")).toBe(onDisk);
  });
});
