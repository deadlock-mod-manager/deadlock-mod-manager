import {
  profileTestBackend,
  profileTestLogger,
  modFor,
  snapshotFor,
  snapshotMissing,
} from "./profiles.test-support";
import { beforeEach, describe, expect, it } from "bun:test";
import { create } from "zustand";
import type { ModDto } from "@deadlock-mods/shared";
import { ModStatus, type LocalMod } from "@/types/mods";
import {
  createProfileId,
  type ModProfile,
  type ProfileId,
  type ProfileVpkSnapshot,
} from "@/types/profiles";
import type { ModsState } from "./mods";
import type { ProfilesState } from "./profiles";
import {
  createNextMatchSkinsSlice,
  type NextMatchSkinsState,
} from "./next-match-skins";

// Bun evaluates static imports before module mocks; load the slice after its IPC/API mocks.
const { createProfilesSlice } = await import("./profiles");

const defaultProfileId = createProfileId("default");
const secondaryProfileId = createProfileId("secondary");

const profileFor = (id: string, mods: LocalMod[] = []): ModProfile => ({
  id: createProfileId(id),
  name: id,
  createdAt: new Date(0),
  enabledMods: {},
  isDefault: id === "default",
  folderName: id === "default" ? null : id,
  mods,
});
type TestStore = ProfilesState &
  NextMatchSkinsState &
  Pick<ModsState, "localMods" | "ownSkins">;
const createTestStore = () =>
  create<TestStore>()((set, get, api) => ({
    ...createProfilesSlice(set, get, api),
    ...createNextMatchSkinsSlice(set, get, api),
    localMods: [],
    ownSkins: {},
  }));
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const addModToProfile = (
  store: ReturnType<typeof createTestStore>,
  profileId: ProfileId,
  remoteId: string,
) =>
  store.setState((state) => {
    const profile = state.profiles[profileId];
    if (!profile) throw new Error(`Expected profile ${profileId}`);
    return {
      profiles: {
        ...state.profiles,
        [profileId]: { ...profile, mods: [...profile.mods, modFor(remoteId)] },
      },
    };
  });

beforeEach(() => {
  profileTestLogger.warn.mockClear();
  profileTestLogger.error.mockClear();
  profileTestBackend.readSnapshot = async () => snapshotFor();
  profileTestBackend.readMetadata = async (id) => modFor(id);
  profileTestBackend.readLocalMetadata = async (id) => modFor(id);
  profileTestBackend.forgetOrphans = async (_folder, modIds) => modIds;
  profileTestBackend.listProfileFolders = async () => [];
  profileTestBackend.gameinfoSearchPaths = ["citadel/addons/secondary"];
  profileTestBackend.switchProfile = async () => {};
  profileTestBackend.seedManifest = async () => {};
  profileTestBackend.deleteProfileFolder = async () => {};
});

it("switches the active profile and its mods in the same observable snapshot", async () => {
  const store = createTestStore();
  const firstMod = modFor("7");
  const secondMod = modFor("42");
  store.setState({
    profiles: {
      [defaultProfileId]: profileFor("default", [firstMod]),
      [secondaryProfileId]: profileFor("secondary", [secondMod]),
    },
    activeProfileId: defaultProfileId,
    localMods: [firstMod],
    syncProfileEnabledMods: async () => {},
  });
  const observed: { profileId: string; modIds: string[] }[] = [];
  const unsubscribe = store.subscribe((state) => {
    observed.push({
      profileId: state.activeProfileId,
      modIds: state.localMods.map((mod) => mod.remoteId),
    });
  });
  try {
    const result = await store.getState().switchToProfile(secondaryProfileId);
    expect(result.errors).toEqual([]);
    const switched = observed.filter(
      ({ profileId }) => profileId === secondaryProfileId,
    );
    expect(switched.length).toBeGreaterThan(0);
    for (const snapshot of switched) expect(snapshot.modIds).toEqual(["42"]);
  } finally {
    unsubscribe();
  }
});

it("keeps what landed in the target profile while the switch ran", async () => {
  const store = createTestStore();
  const backendSwitch = deferred<void>();
  profileTestBackend.switchProfile = () => backendSwitch.promise;
  store.setState({
    profiles: {
      [defaultProfileId]: profileFor("default", [modFor("7")]),
      [secondaryProfileId]: profileFor("secondary", [modFor("42")]),
    },
    activeProfileId: defaultProfileId,
    localMods: [modFor("7")],
    syncProfileEnabledMods: async () => {},
  });

  const switching = store.getState().switchToProfile(secondaryProfileId);
  // A download for the target profile completes while the backend switches.
  addModToProfile(store, secondaryProfileId, "99");
  backendSwitch.resolve();
  await switching;

  const { profiles, localMods } = store.getState();
  expect(
    profiles[secondaryProfileId]?.mods.map((mod) => mod.remoteId),
    "the switch wrote back the profile it read before the backend call",
  ).toEqual(["42", "99"]);
  expect(localMods.map((mod) => mod.remoteId)).toEqual(["42", "99"]);
});

it("keeps what landed in Default while a failed delete rolled back to it", async () => {
  const store = createTestStore();
  store.setState({
    profiles: {
      [defaultProfileId]: profileFor("default", [modFor("7")]),
      [secondaryProfileId]: profileFor("secondary", [modFor("42")]),
    },
    activeProfileId: secondaryProfileId,
    localMods: [modFor("42")],
  });
  profileTestBackend.deleteProfileFolder = async () => {
    // A download for Default completes between the switch and the failed delete.
    addModToProfile(store, defaultProfileId, "99");
    throw new Error("folder is locked");
  };

  const result = await store.getState().deleteProfile(secondaryProfileId);

  expect(result).toBe("failed");
  const { localMods, activeProfileId } = store.getState();
  expect(activeProfileId).toBe(defaultProfileId);
  expect(
    localMods.map((mod) => mod.remoteId),
    "the rollback activated the Default profile it read before the backend call",
  ).toEqual(["7", "99"]);
});

describe("syncing profiles with the filesystem", () => {
  it("keeps what landed in a recovered profile while the fallback switch ran", async () => {
    const store = createTestStore();
    const backendSwitch = deferred<void>();
    const switchStarted = deferred<void>();
    profileTestBackend.switchProfile = () => {
      switchStarted.resolve();
      return backendSwitch.promise;
    };
    profileTestBackend.listProfileFolders = async () => ["recovered"];
    store.setState({
      profiles: {
        [defaultProfileId]: profileFor("default"),
        [secondaryProfileId]: profileFor("secondary"),
        [createProfileId("recovered")]: {
          ...profileFor("recovered"),
          folderName: null,
        },
      },
      activeProfileId: secondaryProfileId,
      syncProfileEnabledMods: async () => {},
    });

    const syncing = store.getState().syncProfilesWithFilesystem();
    await switchStarted.promise;
    addModToProfile(store, createProfileId("recovered"), "99");
    backendSwitch.resolve();
    await syncing;

    const recovered = store.getState().profiles[createProfileId("recovered")];
    expect(recovered?.folderName).toBe("recovered");
    expect(
      recovered?.mods.map((mod) => mod.remoteId),
      "the sync wrote back the profile it read before the fallback switch",
    ).toEqual(["99"]);
  });

  it("keeps a profile's mods when its folder was renamed", async () => {
    const store = createTestStore();
    const renamedId = createProfileId("profile_123_abc");
    profileTestBackend.listProfileFolders = async () => ["profile_123_abc_New"];
    store.setState({
      profiles: {
        [defaultProfileId]: profileFor("default"),
        [renamedId]: {
          ...profileFor("profile_123_abc", [modFor("42")]),
          folderName: "profile_123_abc_Old",
        },
      },
      activeProfileId: defaultProfileId,
    });

    await store.getState().syncProfilesWithFilesystem();

    const renamed = store.getState().profiles[renamedId];
    expect(renamed?.folderName).toBe("profile_123_abc_New");
    expect(renamed?.mods.map((mod) => mod.remoteId)).toEqual(["42"]);
  });

  it("reports a failed folder scan and lets the user retry", async () => {
    const store = createTestStore();
    const { syncProfilesWithFilesystem } = store.getState();
    profileTestBackend.listProfileFolders = async () => {
      throw new Error("Cannot read the profiles folder");
    };

    expect(await syncProfilesWithFilesystem()).toBe("failed");
    profileTestBackend.listProfileFolders = async () => ["secondary"];
    expect(await syncProfilesWithFilesystem()).toBe("synced");
    expect(store.getState().profiles[secondaryProfileId]?.folderName).toBe(
      "secondary",
    );
  });

  it("keeps a pending folder scan and a reinstall from changing each other's profile", async () => {
    const store = createTestStore();
    const folders = deferred<string[]>();
    profileTestBackend.listProfileFolders = () => folders.promise;
    store.setState({
      profiles: {
        [defaultProfileId]: profileFor("default"),
        [secondaryProfileId]: profileFor("secondary", [modFor("42")]),
      },
      activeProfileId: secondaryProfileId,
      localMods: [modFor("42")],
      syncProfileEnabledMods: async () => {},
    });
    const {
      openProfileReinstall,
      startProfileReinstall,
      closeProfileReinstall,
      syncProfilesWithFilesystem,
      switchToProfile,
      deleteProfile,
    } = store.getState();

    openProfileReinstall();
    const scan = syncProfilesWithFilesystem();
    expect(startProfileReinstall(secondaryProfileId)).toBe(false);
    folders.resolve(["secondary"]);
    await scan;

    expect(startProfileReinstall(secondaryProfileId)).toBe(true);
    profileTestBackend.listProfileFolders = async () => [];
    expect(await syncProfilesWithFilesystem()).toBe("skipped");
    await switchToProfile(defaultProfileId);
    expect(await deleteProfile(secondaryProfileId)).toBe("installing");
    expect(store.getState().activeProfileId).toBe(secondaryProfileId);
    expect(store.getState().localMods.map((mod) => mod.remoteId)).toEqual([
      "42",
    ]);

    closeProfileReinstall();
    await syncProfilesWithFilesystem();
    expect(store.getState().activeProfileId).toBe(defaultProfileId);
    expect(store.getState().profiles[secondaryProfileId]).toBeUndefined();
  });

  it("keeps Default active and retries the failed gameinfo switch until it succeeds", async () => {
    const store = createTestStore();
    const defaultMod = modFor("7");
    store.setState({
      profiles: {
        [defaultProfileId]: profileFor("default", [defaultMod]),
        [secondaryProfileId]: profileFor("secondary", [modFor("42")]),
      },
      activeProfileId: secondaryProfileId,
      localMods: [modFor("42")],
    });
    let mounted: string | null = "secondary";
    profileTestBackend.switchProfile = async () => {
      throw new Error("gameinfo.gi validation failed");
    };

    const { syncProfilesWithFilesystem } = store.getState();
    expect(await syncProfilesWithFilesystem()).toBe("failed");

    const state = store.getState();
    expect(state.profiles[secondaryProfileId]).toBeUndefined();
    expect(state.activeProfileId).toBe(defaultProfileId);
    expect(state.localMods).toEqual([defaultMod]);

    expect(await syncProfilesWithFilesystem()).toBe("failed");
    profileTestBackend.switchProfile = async (folder) => {
      mounted = folder;
    };
    expect(await syncProfilesWithFilesystem()).toBe("synced");
    expect(mounted).toBeNull();
    expect(store.getState().localMods).toEqual([defaultMod]);

    profileTestBackend.switchProfile = async () => {
      throw new Error("A completed switch should not be repeated");
    };
    expect(await syncProfilesWithFilesystem()).toBe("synced");
  });

  it.each([
    { source: "game launch", paths: ["citadel/addons"] },
    {
      source: "server join",
      paths: ["citadel/addons/server_1", "citadel/addons"],
    },
  ])(
    "skips the guarded switch when a $source already mounted Default",
    async ({ paths }) => {
      const store = createTestStore();
      store.setState({ pendingDefaultProfileSwitch: true });
      profileTestBackend.gameinfoSearchPaths = paths;
      profileTestBackend.switchProfile = async () => {
        throw new Error("The game is running");
      };

      const { syncProfilesWithFilesystem } = store.getState();
      expect(await syncProfilesWithFilesystem()).toBe("synced");
      expect(store.getState().pendingDefaultProfileSwitch).toBe(false);
    },
  );

  it("drops the pending fallback when the user switches to another profile", async () => {
    const store = createTestStore();
    const other = createProfileId("other");
    store.setState({
      profiles: {
        [defaultProfileId]: profileFor("default"),
        [secondaryProfileId]: profileFor("secondary"),
        [other]: profileFor("other"),
      },
      activeProfileId: secondaryProfileId,
      syncProfileEnabledMods: async () => {},
    });
    const { syncProfilesWithFilesystem, switchToProfile } = store.getState();
    profileTestBackend.listProfileFolders = async () => ["other"];
    profileTestBackend.switchProfile = async () => {
      throw new Error("Cannot switch to Default");
    };
    expect(await syncProfilesWithFilesystem()).toBe("failed");

    let mounted: string | null = "secondary";
    profileTestBackend.switchProfile = async (folder) => {
      mounted = folder;
    };
    await switchToProfile(other);
    expect(await syncProfilesWithFilesystem()).toBe("synced");
    expect(store.getState().activeProfileId).toBe(other);
    expect(mounted).toBe("other");
  });

  it("falls back to Default when the active profile's folder was renamed and the switch fails", async () => {
    const store = createTestStore();
    const renamedId = createProfileId("profile_123_abc");
    profileTestBackend.listProfileFolders = async () => ["profile_123_abc_New"];
    profileTestBackend.switchProfile = async () => {
      throw new Error("gameinfo.gi validation failed");
    };
    store.setState({
      profiles: {
        [defaultProfileId]: profileFor("default"),
        [renamedId]: {
          ...profileFor("profile_123_abc", [modFor("42")]),
          folderName: "profile_123_abc_Old",
        },
      },
      activeProfileId: renamedId,
      // Unsaved library changes the fallback switch writes into the profile.
      localMods: [modFor("42"), modFor("43")],
    });

    await store.getState().syncProfilesWithFilesystem();

    const state = store.getState();
    expect(state.activeProfileId).toBe(defaultProfileId);
    expect(state.profiles[renamedId]?.folderName).toBe("profile_123_abc_New");
    expect(state.profiles[renamedId]?.mods.map((mod) => mod.remoteId)).toEqual([
      "42",
      "43",
    ]);
  });
});

it("keeps a pick through a failed switch and never reapplies it after leaving the profile", async () => {
  const store = createTestStore();
  const pick = { profileId: defaultProfileId, heroKey: "Haze", remoteId: "7" };
  store.setState({
    profiles: {
      [defaultProfileId]: profileFor("default"),
      [secondaryProfileId]: profileFor("secondary"),
    },
    syncProfileEnabledMods: async () => {},
  });
  const { setOwnSkinPick, switchToProfile } = store.getState();
  setOwnSkinPick(pick);
  profileTestBackend.switchProfile = async () => {
    throw new Error("gameinfo.gi validation failed");
  };
  await switchToProfile(secondaryProfileId);
  expect(store.getState().ownSkinPicks).toEqual([pick]);
  profileTestBackend.switchProfile = async () => {};
  await switchToProfile(secondaryProfileId);
  expect(store.getState().ownSkinPicks).toEqual([]);
  setOwnSkinPick(pick);
  expect(store.getState().ownSkinPicks).toEqual([]);
  await switchToProfile(defaultProfileId);
  expect(store.getState().ownSkinPicks).toEqual([]);
});

const installedMod = (): LocalMod => ({
  ...modFor("42"),
  status: ModStatus.Installed,
  installedVpks: ["pak01_dir.vpk"],
});

const trackInstalled = (store: ReturnType<typeof createTestStore>) => {
  const mod = installedMod();
  store.setState({
    profiles: {
      [defaultProfileId]: {
        ...profileFor("default", [mod]),
        enabledMods: {
          "42": { remoteId: "42", enabled: true, lastModified: new Date(0) },
        },
      },
    },
    localMods: [mod],
  });
};

const emptySnapshot = (): ProfileVpkSnapshot => ({
  manifest: { version: 3, mods: {} },
  files: [],
  missing: [],
});

describe("empty profile manifests", () => {
  it("drops stale installs and enabled records when the addons folder is empty", async () => {
    const store = createTestStore();
    const mods = [
      installedMod(),
      { ...modFor("43"), installedVpks: ["43_parked.vpk"] },
      modFor("44"),
      modFor("45"),
    ];
    store.setState({
      profiles: {
        [defaultProfileId]: {
          ...profileFor("default", mods),
          enabledMods: {
            "42": { remoteId: "42", enabled: true, lastModified: new Date(0) },
            "44": { remoteId: "44", enabled: true, lastModified: new Date(0) },
          },
        },
      },
      localMods: mods,
    });
    profileTestBackend.readSnapshot = async () => emptySnapshot();
    const forgotten: string[][] = [];
    profileTestBackend.forgetOrphans = async (_folder, modIds) => {
      forgotten.push(modIds);
      return modIds;
    };

    expect(await store.getState().restoreModsFromManifest()).toEqual([
      "Mod 42",
      "Mod 43",
      "Mod 44",
    ]);
    expect(store.getState().localMods).toEqual([modFor("45")]);
    expect(store.getState().profiles[defaultProfileId].mods).toEqual([
      modFor("45"),
    ]);
    expect(store.getState().profiles[defaultProfileId].enabledMods).toEqual({});
    expect(forgotten).toEqual([]);
    expect(profileTestLogger.warn).not.toHaveBeenCalled();
    expect(profileTestLogger.error).not.toHaveBeenCalled();
    expect(await store.getState().restoreModsFromManifest()).toEqual([]);
  });

  it("leaves a brand-new empty profile alone without errors", async () => {
    const store = createTestStore();
    const profile = store.getState().profiles[defaultProfileId];
    profileTestBackend.readSnapshot = async () => emptySnapshot();
    expect(await store.getState().restoreModsFromManifest()).toEqual([]);
    expect(store.getState().profiles[defaultProfileId]).toBe(profile);
    expect(store.getState().localMods).toEqual([]);
    expect(profileTestLogger.warn).not.toHaveBeenCalled();
    expect(profileTestLogger.error).not.toHaveBeenCalled();
  });

  it("reconciles an inactive wiped profile without changing the active library", async () => {
    const store = createTestStore();
    trackInstalled(store);
    const active = store.getState().profiles[defaultProfileId];
    store.setState({
      profiles: {
        [defaultProfileId]: active,
        [secondaryProfileId]: {
          ...profileFor("secondary", [installedMod()]),
          enabledMods: active.enabledMods,
        },
      },
    });
    profileTestBackend.readSnapshot = async (folder) =>
      folder === null ? snapshotFor() : emptySnapshot();
    expect(await store.getState().restoreModsFromManifest()).toEqual([
      "Mod 42",
    ]);
    expect(store.getState().profiles[secondaryProfileId].mods).toEqual([]);
    expect(store.getState().profiles[secondaryProfileId].enabledMods).toEqual(
      {},
    );
    expect(store.getState().localMods).toEqual(active.mods);
    expect(store.getState().profiles[defaultProfileId].enabledMods).toEqual(
      active.enabledMods,
    );
  });

  it.each([
    { shard: 1, filename: "pak01_dir.vpk", locator: "pak01_dir.vpk" },
    { shard: 2, filename: "pak01_dir.vpk", locator: "addons2/pak01_dir.vpk" },
    { shard: 1, filename: "42_original.vpk", locator: "42_original.vpk" },
  ])("preserves legacy records while VPKs remain: %j", async (file) => {
    const store = createTestStore();
    trackInstalled(store);
    profileTestBackend.readSnapshot = async () => ({
      ...emptySnapshot(),
      files: [file],
    });
    expect(await store.getState().restoreModsFromManifest()).toEqual([]);
    expect(store.getState().localMods).toEqual([installedMod()]);
    expect(
      store.getState().profiles[defaultProfileId].enabledMods["42"]?.enabled,
    ).toBe(true);
  });

  it("drops a missing tracked mod while preserving unrelated and legacy VPKs", async () => {
    const store = createTestStore();
    trackInstalled(store);
    const active = store.getState().profiles[defaultProfileId];
    const missing = {
      ...modFor("43"),
      status: ModStatus.Installed,
      installedVpks: ["pak02_dir.vpk"],
    };
    const mods = [...active.mods, missing];
    store.setState({
      profiles: { [defaultProfileId]: { ...active, mods } },
      localMods: mods,
    });
    profileTestBackend.readSnapshot = async () => ({
      ...snapshotFor(),
      manifest: emptySnapshot().manifest,
    });
    expect(await store.getState().restoreModsFromManifest()).toEqual([
      "Mod 43",
    ]);
    expect(store.getState().localMods).toEqual([installedMod()]);
  });

  it("keeps legacy records with unknown locators while VPKs remain", async () => {
    const store = createTestStore();
    const mod = { ...installedMod(), installedVpks: undefined };
    store.setState({
      profiles: { [defaultProfileId]: profileFor("default", [mod]) },
      localMods: [mod],
    });
    profileTestBackend.readSnapshot = async () => ({
      ...snapshotFor(),
      manifest: emptySnapshot().manifest,
    });
    expect(await store.getState().restoreModsFromManifest()).toEqual([]);
    expect(store.getState().localMods).toEqual([mod]);
    profileTestBackend.readSnapshot = async () => emptySnapshot();
    expect(await store.getState().restoreModsFromManifest()).toEqual([
      "Mod 42",
    ]);
  });

  it.each([
    ModStatus.Downloading,
    ModStatus.Extracting,
    ModStatus.Installing,
    ModStatus.Removing,
    ModStatus.Paused,
  ])("preserves a mod owned by an operation: %s", async (status) => {
    const store = createTestStore();
    const mod = { ...installedMod(), status };
    store.setState({
      profiles: { [defaultProfileId]: profileFor("default", [mod]) },
      localMods: [mod],
    });
    profileTestBackend.readSnapshot = async () => emptySnapshot();
    expect(await store.getState().restoreModsFromManifest()).toEqual([]);
    expect(store.getState().localMods).toEqual([mod]);
  });

  it("preserves installed records when the snapshot fails or is not ready", async () => {
    const store = createTestStore();
    trackInstalled(store);
    profileTestBackend.readSnapshot = async () => {
      throw new Error("Game path not set");
    };
    expect(await store.getState().restoreModsFromManifest()).toEqual([]);
    expect(store.getState().localMods).toEqual([installedMod()]);
    expect(
      store.getState().profiles[defaultProfileId].enabledMods["42"]?.enabled,
    ).toBe(true);
  });

  it("waits for a successful snapshot before removing stale installs", async () => {
    const store = createTestStore();
    trackInstalled(store);
    const snapshot = deferred<ProfileVpkSnapshot>();
    profileTestBackend.readSnapshot = () => snapshot.promise;
    const pending = store.getState().restoreModsFromManifest();
    await Promise.resolve();
    expect(store.getState().localMods).toEqual([installedMod()]);
    snapshot.resolve(emptySnapshot());
    expect(await pending).toEqual(["Mod 42"]);
    expect(store.getState().localMods).toEqual([]);
  });

  it("rejects a stale empty snapshot after a newer profile operation", async () => {
    const store = createTestStore();
    trackInstalled(store);
    const snapshot = deferred<ProfileVpkSnapshot>();
    profileTestBackend.readSnapshot = () => snapshot.promise;
    const pending = store.getState().restoreModsFromManifest();
    await Promise.resolve();
    store.getState().bumpProfileSyncRevision(createProfileId("default"));
    snapshot.resolve(emptySnapshot());
    expect(await pending).toEqual([]);
    expect(store.getState().localMods).toEqual([installedMod()]);
    expect(
      store.getState().profiles[defaultProfileId].enabledMods["42"]?.enabled,
    ).toBe(true);
  });
});

describe("mods whose VPKs were deleted", () => {
  it("removes a mod whose every VPK is gone and reports its name", async () => {
    const store = createTestStore();
    trackInstalled(store);
    const forgotten: string[][] = [];
    profileTestBackend.readSnapshot = async () =>
      snapshotMissing(["original.vpk"], true);
    profileTestBackend.forgetOrphans = async (_folder, modIds) => {
      forgotten.push(modIds);
      return modIds;
    };
    expect(await store.getState().restoreModsFromManifest()).toEqual([
      "Mod 42",
    ]);
    expect(forgotten).toEqual([["42"]]);
    expect(store.getState().localMods).toEqual([]);
    expect(store.getState().profiles[defaultProfileId].mods).toEqual([]);
    expect(store.getState().profiles[defaultProfileId].enabledMods).toEqual({});
  });

  it("keeps a mod the backend no longer considers orphaned", async () => {
    const store = createTestStore();
    trackInstalled(store);
    profileTestBackend.readSnapshot = async () =>
      snapshotMissing(["original.vpk"], true);
    profileTestBackend.forgetOrphans = async () => [];
    expect(await store.getState().restoreModsFromManifest()).toEqual([]);
    expect(store.getState().localMods).toHaveLength(1);
  });

  it("does not restore an orphaned manifest entry the store never had", async () => {
    const store = createTestStore();
    profileTestBackend.readSnapshot = async () =>
      snapshotMissing(["original.vpk"], true);
    await store.getState().restoreModsFromManifest();
    expect(store.getState().localMods).toEqual([]);
  });

  it("leaves an orphaned mod alone while it is being installed", async () => {
    const store = createTestStore();
    const installing = { ...modFor("42"), status: ModStatus.Installing };
    store.setState({
      profiles: { [defaultProfileId]: profileFor("default", [installing]) },
      localMods: [installing],
    });
    profileTestBackend.readSnapshot = async () =>
      snapshotMissing(["original.vpk"], true);
    profileTestBackend.forgetOrphans = async () => {
      throw new Error("A mod being installed must not be forgotten");
    };
    await store.getState().restoreModsFromManifest();
    expect(store.getState().localMods).toEqual([installing]);
  });

  it("flags a mod that lost some files, and clears the flag once they return", async () => {
    const store = createTestStore();
    trackInstalled(store);
    profileTestBackend.readSnapshot = async () =>
      snapshotMissing(["original.vpk"], false);
    await store.getState().restoreModsFromManifest();
    expect(store.getState().localMods[0].missingVpks).toEqual(["original.vpk"]);
    expect(
      store.getState().profiles[defaultProfileId].mods[0].missingVpks,
    ).toEqual(["original.vpk"]);

    profileTestBackend.readSnapshot = async () => snapshotFor();
    await store.getState().restoreModsFromManifest();
    expect(store.getState().localMods[0].missingVpks).toEqual([]);
    expect(store.getState().localMods[0].status).toBe(ModStatus.Installed);
  });

  it("runs overlapping reconciliations one after another", async () => {
    const store = createTestStore();
    trackInstalled(store);
    const first = deferred<ProfileVpkSnapshot>();
    let reads = 0;
    profileTestBackend.readSnapshot = () => {
      reads += 1;
      return reads === 1
        ? first.promise
        : Promise.resolve(snapshotMissing(["original.vpk"], true));
    };
    const earlier = store.getState().restoreModsFromManifest();
    const later = store.getState().restoreModsFromManifest();
    await Promise.resolve();
    expect(reads).toBe(1);
    first.resolve(snapshotFor());
    await earlier;
    expect(await later).toEqual(["Mod 42"]);
  });
});

describe("profile snapshot reconciliation", () => {
  it("does not recreate purged ownership from a stale legacy sync", async () => {
    const store = createTestStore();
    trackInstalled(store);
    const first = deferred<ProfileVpkSnapshot>();
    profileTestBackend.readSnapshot = () => first.promise;
    let seedCalls = 0;
    profileTestBackend.seedManifest = async () => {
      seedCalls += 1;
    };
    const pending = store.getState().syncProfileEnabledMods(defaultProfileId);
    store.getState().bumpProfileSyncRevision(defaultProfileId);
    first.resolve({ ...snapshotFor(), manifest: { version: 3, mods: {} } });
    await pending;
    expect(seedCalls).toBe(0);
  });

  it("recovers a local placeholder from disk without querying GameBanana", async () => {
    const store = createTestStore();
    const id = "local-aa83cfac-def9-4a7a-820b-1e004e30ca29";
    profileTestBackend.readSnapshot = async () => snapshotFor(id);
    let remoteReads = 0;
    profileTestBackend.readMetadata = async () => {
      remoteReads += 1;
      throw new Error("Local mods are not in GameBanana");
    };
    profileTestBackend.readLocalMetadata = async () => {
      throw new Error("Metadata not written yet");
    };
    await store.getState().restoreModsFromManifest();
    expect(store.getState().localMods[0].metadataPending).toBe(true);
    await store.getState().restoreModsFromManifest();
    expect(profileTestLogger.warn).toHaveBeenCalledTimes(1);
    profileTestBackend.readLocalMetadata = async () => ({
      name: "My local skin",
      author: "Local author",
      description: "My description",
      category: "Skins",
      remoteUrl: "local://manual",
      isMap: false,
    });
    await store.getState().restoreModsFromManifest();
    expect(store.getState().localMods[0].name).toBe("My local skin");
    expect(store.getState().localMods[0].author).toBe("Local author");
    expect(store.getState().localMods[0].metadataPending).toBe(false);
    expect(store.getState().localMods[0].installedVpks).toEqual([
      "pak01_dir.vpk",
    ]);
    expect(store.getState().profiles[defaultProfileId].mods).toEqual(
      store.getState().localMods,
    );
    expect(remoteReads).toBe(0);
  });

  it("recovers source identity without claiming cached latest is installed", async () => {
    const store = createTestStore();
    const id = `source-${"a".repeat(64)}`;
    profileTestBackend.readSnapshot = async () => snapshotFor(id);
    profileTestBackend.readMetadata = async () => ({
      ...modFor(id),
      source: {
        sourceKey: "accepted",
        sourceId: "example",
        sourceName: "Example",
        acceptedOrigin: "https://example.org",
        descriptorUrl: "https://example.org/source.json",
        listingId: "42",
        releaseId: "latest",
        contentRevision: "latest",
        artifactIds: ["pack"],
        componentIds: ["blue"],
        iconUrl: null,
      },
    });
    await store.getState().restoreModsFromManifest();
    const recovered = store.getState().localMods[0];
    expect(recovered.source?.sourceKey).toBe("accepted");
    expect(recovered.source?.releaseId).toBe("");
    expect(recovered.source?.artifactIds).toEqual([]);
    expect(recovered.installedVpks).toEqual(["pak01_dir.vpk"]);
  });

  it("allows overlapping syncs for different profiles", async () => {
    const store = createTestStore();
    store.setState({
      profiles: {
        [defaultProfileId]: profileFor("default", [modFor("42")]),
        [secondaryProfileId]: profileFor("secondary", [modFor("42")]),
      },
    });
    const first = deferred<ProfileVpkSnapshot>();
    profileTestBackend.readSnapshot = (folder) =>
      folder === null ? first.promise : Promise.resolve(snapshotFor());
    const pending = store
      .getState()
      .syncProfileEnabledMods(createProfileId("default"));
    await store.getState().syncProfileEnabledMods(createProfileId("secondary"));
    first.resolve(snapshotFor());
    await pending;
    expect(store.getState().profiles[defaultProfileId].mods[0].status).toBe(
      ModStatus.Installed,
    );
    expect(store.getState().profiles[secondaryProfileId].mods[0].status).toBe(
      ModStatus.Installed,
    );
  });

  it("rejects a stale sync for the same profile", async () => {
    const store = createTestStore();
    store.setState({
      profiles: { [defaultProfileId]: profileFor("default", [modFor("42")]) },
    });
    const first = deferred<ProfileVpkSnapshot>();
    profileTestBackend.readSnapshot = () => first.promise;
    const pending = store
      .getState()
      .syncProfileEnabledMods(createProfileId("default"));
    store.getState().bumpProfileSyncRevision(createProfileId("default"));
    first.resolve(snapshotFor());
    await pending;
    expect(store.getState().profiles[defaultProfileId].mods[0].status).toBe(
      ModStatus.Downloaded,
    );
  });

  it("does not restore installed status from a VPK in the wrong shard", async () => {
    const store = createTestStore();
    profileTestBackend.readSnapshot = async () => snapshotFor("42", 2);
    await store.getState().restoreModsFromManifest();
    expect(store.getState().localMods[0].status).toBe(ModStatus.Downloaded);
    expect(store.getState().localMods[0].installedVpks).toEqual([]);
    expect(store.getState().profiles[defaultProfileId].enabledMods).toEqual({});
  });

  it("refreshes placeholder metadata on a later restoration", async () => {
    const store = createTestStore();
    profileTestBackend.readMetadata = async () => {
      throw new Error("Catalog temporarily unavailable");
    };
    await store.getState().restoreModsFromManifest();
    expect(store.getState().localMods[0].metadataPending).toBe(true);
    expect(store.getState().localMods[0].status).toBe(ModStatus.Installed);
    profileTestBackend.readMetadata = async (id) => modFor(id);
    await store.getState().restoreModsFromManifest();
    expect(store.getState().localMods).toHaveLength(1);
    expect(store.getState().localMods[0].name).toBe("Mod 42");
    expect(store.getState().localMods[0].metadataPending).toBe(false);
    expect(store.getState().localMods[0].installedVpks).toEqual([
      "pak01_dir.vpk",
    ]);
  });

  it("validates files for placeholders when metadata is unavailable", async () => {
    const store = createTestStore();
    profileTestBackend.readSnapshot = async () => ({
      ...snapshotFor(),
      files: [],
    });
    profileTestBackend.readMetadata = async () => {
      throw new Error("Offline");
    };
    await store.getState().restoreModsFromManifest();
    expect(store.getState().localMods[0].metadataPending).toBe(true);
    expect(store.getState().localMods[0].status).toBe(ModStatus.Downloaded);
  });

  it("merges into current profile state after waiting for metadata", async () => {
    const store = createTestStore();
    const started = deferred<void>();
    const metadata = deferred<ModDto>();
    profileTestBackend.readMetadata = () => {
      started.resolve();
      return metadata.promise;
    };
    const pending = store.getState().restoreModsFromManifest();
    await started.promise;
    const concurrent = modFor("99");
    store.setState({
      profiles: { [defaultProfileId]: profileFor("default", [concurrent]) },
      localMods: [concurrent],
    });
    metadata.resolve(modFor("42"));
    await pending;
    expect(store.getState().localMods.map((mod) => mod.remoteId)).toEqual([
      "99",
      "42",
    ]);
  });

  it("repairs a tracked mod whose install state lost the manifest's VPKs", async () => {
    const store = createTestStore();
    const stale = {
      ...modFor("42"),
      status: ModStatus.Downloading,
      installedVpks: undefined,
    };
    store.setState({
      profiles: { [defaultProfileId]: profileFor("default", [stale]) },
      localMods: [stale],
    });
    await store.getState().restoreModsFromManifest();
    expect(store.getState().localMods).toHaveLength(1);
    expect(store.getState().localMods[0].status).toBe(ModStatus.Installed);
    expect(store.getState().localMods[0].installedVpks).toEqual([
      "pak01_dir.vpk",
    ]);
    expect(
      store.getState().profiles[defaultProfileId].enabledMods["42"]?.enabled,
    ).toBe(true);
  });

  it("drops install state the manifest's files no longer back", async () => {
    const store = createTestStore();
    profileTestBackend.readSnapshot = async () => ({
      ...snapshotFor(),
      files: [],
    });
    const installed = {
      ...modFor("42"),
      status: ModStatus.Installed,
      installedVpks: ["pak01_dir.vpk"],
    };
    store.setState({
      profiles: { [defaultProfileId]: profileFor("default", [installed]) },
      localMods: [installed],
    });
    await store.getState().restoreModsFromManifest();
    expect(store.getState().localMods[0].status).toBe(ModStatus.Downloaded);
    expect(store.getState().localMods[0].installedVpks).toEqual([]);
    expect(
      store.getState().profiles[defaultProfileId].enabledMods["42"],
    ).toBeUndefined();
  });

  it("repairs a profile the user is not in, without a catalog lookup", async () => {
    const store = createTestStore();
    const healthy = {
      ...modFor("42"),
      status: ModStatus.Installed,
      installedVpks: ["pak01_dir.vpk"],
    };
    const stale = { ...modFor("42"), status: ModStatus.Downloading };
    store.setState({
      profiles: {
        [defaultProfileId]: profileFor("default", [healthy]),
        [secondaryProfileId]: profileFor("secondary", [stale]),
      },
      localMods: [healthy],
    });
    profileTestBackend.readMetadata = async () => {
      throw new Error("A repair must not consult the catalog");
    };
    await store.getState().restoreModsFromManifest();
    const repaired = store.getState().profiles[secondaryProfileId];
    expect(repaired.mods[0].status).toBe(ModStatus.Installed);
    expect(repaired.mods[0].installedVpks).toEqual(["pak01_dir.vpk"]);
    expect(repaired.enabledMods["42"]?.enabled).toBe(true);
    expect(store.getState().localMods).toEqual([healthy]);
  });

  it("leaves a tracked mod alone while it is being installed", async () => {
    const store = createTestStore();
    const installing = {
      ...modFor("42"),
      status: ModStatus.Installing,
      installedVpks: undefined,
    };
    store.setState({
      profiles: { [defaultProfileId]: profileFor("default", [installing]) },
      localMods: [installing],
    });
    await store.getState().restoreModsFromManifest();
    expect(store.getState().localMods[0].status).toBe(ModStatus.Installing);
    expect(store.getState().localMods[0].installedVpks).toBeUndefined();
  });

  it("does not resurrect a mod removed during metadata lookup", async () => {
    const store = createTestStore();
    const started = deferred<void>();
    const metadata = deferred<ModDto>();
    profileTestBackend.readMetadata = () => {
      started.resolve();
      return metadata.promise;
    };
    const pending = store.getState().restoreModsFromManifest();
    await started.promise;
    store.getState().bumpProfileSyncRevision(createProfileId("default"));
    metadata.resolve(modFor("42"));
    await pending;
    expect(store.getState().localMods).toEqual([]);
  });
});

const archive = (name: string) => ({
  url: `https://files.example/${name}`,
  size: 100,
  name,
  description: null,
  createdAt: null,
  updatedAt: null,
  md5Checksum: null,
});
const base = archive("charlie-base.zip");
const effects = archive("charlie-effects.zip");
const installed = (modId: string) => ({
  modId,
  modName: `Mod ${modId}`,
  installedVpks: ["pak01_dir.vpk"],
});
const catalog = (...ids: string[]) =>
  new Map<string, ModDto>(ids.map((id) => [id, modFor(id)]));

describe("mods a profile import installed", () => {
  it("keeps the archives the import fetched, in a profile the user isn't in", () => {
    const store = createTestStore();
    store.setState({
      profiles: {
        [defaultProfileId]: profileFor("default"),
        [secondaryProfileId]: profileFor("secondary"),
      },
      activeProfileId: defaultProfileId,
    });

    store.getState().applyImportInstalledModsToProfile(
      secondaryProfileId,
      [installed("42")],
      catalog("42", "43"),
      new Map([
        ["42", { downloads: [base, effects], selectedDownloads: [effects] }],
        ["43", { downloads: [base], selectedDownloads: [base] }],
      ]),
    );

    const { mods } = store.getState().profiles[secondaryProfileId];
    expect(mods.map((mod) => mod.remoteId)).toEqual(["42"]);
    expect(mods[0].downloads).toEqual([base, effects]);
    expect(mods[0].selectedDownloads).toEqual([effects]);
    expect(store.getState().localMods).toEqual([]);
  });

  it("replaces an earlier pick when importing into the current profile", () => {
    const store = createTestStore();
    const earlier = {
      ...modFor("42"),
      downloads: [base],
      selectedDownloads: [base],
      status: ModStatus.Installed,
    };
    store.setState({
      profiles: {
        [defaultProfileId]: profileFor("default"),
        [secondaryProfileId]: profileFor("secondary", [earlier]),
      },
      activeProfileId: secondaryProfileId,
      localMods: [earlier],
    });

    store
      .getState()
      .applyImportInstalledModsToProfile(
        secondaryProfileId,
        [installed("42")],
        catalog("42"),
        new Map([
          ["42", { downloads: [base, effects], selectedDownloads: [effects] }],
        ]),
      );

    const state = store.getState();
    for (const mod of [
      state.profiles[secondaryProfileId].mods[0],
      state.localMods[0],
    ]) {
      expect(mod.downloads).toEqual([base, effects]);
      expect(mod.selectedDownloads).toEqual([effects]);
    }
  });

  it("keeps the import's picks when a sync that started earlier finishes later", async () => {
    const store = createTestStore();
    const earlier = {
      ...modFor("42"),
      downloads: [base],
      selectedDownloads: [base],
      status: ModStatus.Installed,
    };
    store.setState({
      profiles: { [secondaryProfileId]: profileFor("secondary", [earlier]) },
      activeProfileId: secondaryProfileId,
      localMods: [earlier],
    });
    const snapshot = deferred<ProfileVpkSnapshot>();
    profileTestBackend.readSnapshot = () => snapshot.promise;
    const sync = store.getState().syncProfileEnabledMods(secondaryProfileId);

    store.getState().applyImportInstalledModsToProfile(
      secondaryProfileId,
      [installed("42"), installed("43")],
      catalog("42", "43"),
      new Map([
        ["42", { downloads: [base, effects], selectedDownloads: [effects] }],
        ["43", { downloads: [base], selectedDownloads: [base] }],
      ]),
    );
    snapshot.resolve(snapshotFor());
    await sync;

    const state = store.getState();
    for (const mods of [
      state.profiles[secondaryProfileId].mods,
      state.localMods,
    ])
      expect(mods.map((mod) => [mod.remoteId, mod.selectedDownloads])).toEqual([
        ["42", [effects]],
        ["43", [base]],
      ]);
    expect(
      Object.keys(state.profiles[secondaryProfileId].enabledMods).sort(),
    ).toEqual(["42", "43"]);
  });

  it("keeps the import's picks in a profile the user isn't in when its earlier sync finishes later", async () => {
    const store = createTestStore();
    const earlier = {
      ...modFor("42"),
      downloads: [base],
      selectedDownloads: [base],
      status: ModStatus.Installed,
    };
    const current = modFor("7");
    store.setState({
      profiles: {
        [defaultProfileId]: profileFor("default", [current]),
        [secondaryProfileId]: profileFor("secondary", [earlier]),
      },
      activeProfileId: defaultProfileId,
      localMods: [current],
    });
    const snapshot = deferred<ProfileVpkSnapshot>();
    profileTestBackend.readSnapshot = () => snapshot.promise;
    const sync = store.getState().syncProfileEnabledMods(secondaryProfileId);

    store
      .getState()
      .applyImportInstalledModsToProfile(
        secondaryProfileId,
        [installed("42")],
        catalog("42"),
        new Map([
          ["42", { downloads: [base, effects], selectedDownloads: [effects] }],
        ]),
      );
    snapshot.resolve(snapshotFor());
    await sync;

    const state = store.getState();
    expect(
      state.profiles[secondaryProfileId].mods[0].selectedDownloads,
    ).toEqual([effects]);
    expect(state.localMods).toEqual([current]);
  });

  it("lets an earlier sync finish when the import installed nothing", async () => {
    const store = createTestStore();
    store.setState({
      profiles: {
        [secondaryProfileId]: profileFor("secondary", [modFor("42")]),
      },
      activeProfileId: secondaryProfileId,
    });
    const snapshot = deferred<ProfileVpkSnapshot>();
    profileTestBackend.readSnapshot = () => snapshot.promise;
    const sync = store.getState().syncProfileEnabledMods(secondaryProfileId);

    store
      .getState()
      .applyImportInstalledModsToProfile(
        secondaryProfileId,
        [],
        catalog("42"),
        new Map(),
      );
    snapshot.resolve(snapshotFor());
    await sync;

    expect(store.getState().profiles[secondaryProfileId].mods[0].status).toBe(
      ModStatus.Installed,
    );
  });

  it("keeps the import's picks when an earlier sync is still recording legacy mods", async () => {
    const store = createTestStore();
    const legacy = {
      ...modFor("42"),
      downloads: [base],
      selectedDownloads: [base],
      status: ModStatus.Installed,
      installedVpks: ["pak01_dir.vpk"],
    };
    store.setState({
      profiles: { [secondaryProfileId]: profileFor("secondary", [legacy]) },
      activeProfileId: secondaryProfileId,
      localMods: [legacy],
    });
    profileTestBackend.readSnapshot = async () => ({
      ...snapshotFor(),
      manifest: { version: 3, mods: {} },
    });
    const seeding = deferred<void>();
    const seeded = deferred<void>();
    profileTestBackend.seedManifest = () => {
      seeding.resolve();
      return seeded.promise;
    };
    const sync = store.getState().syncProfileEnabledMods(secondaryProfileId);
    await seeding.promise;

    store.getState().applyImportInstalledModsToProfile(
      secondaryProfileId,
      [installed("42"), installed("43")],
      catalog("42", "43"),
      new Map([
        ["42", { downloads: [base, effects], selectedDownloads: [effects] }],
        ["43", { downloads: [base], selectedDownloads: [base] }],
      ]),
    );
    seeded.resolve();
    await sync;

    const state = store.getState();
    for (const mods of [
      state.profiles[secondaryProfileId].mods,
      state.localMods,
    ])
      expect(mods.map((mod) => [mod.remoteId, mod.selectedDownloads])).toEqual([
        ["42", [effects]],
        ["43", [base]],
      ]);
    expect(
      Object.keys(state.profiles[secondaryProfileId].enabledMods).sort(),
    ).toEqual(["42", "43"]);
  });

  it("lets a sync of another profile finish", async () => {
    const store = createTestStore();
    const current = modFor("42");
    store.setState({
      profiles: {
        [defaultProfileId]: profileFor("default", [current]),
        [secondaryProfileId]: profileFor("secondary"),
      },
      activeProfileId: defaultProfileId,
      localMods: [current],
    });
    const snapshot = deferred<ProfileVpkSnapshot>();
    profileTestBackend.readSnapshot = () => snapshot.promise;
    const sync = store.getState().syncProfileEnabledMods(defaultProfileId);

    store
      .getState()
      .applyImportInstalledModsToProfile(
        secondaryProfileId,
        [installed("43")],
        catalog("43"),
        new Map([["43", { downloads: [base], selectedDownloads: [base] }]]),
      );
    snapshot.resolve(snapshotFor());
    await sync;

    const state = store.getState();
    for (const mods of [state.profiles[defaultProfileId].mods, state.localMods])
      expect(mods.map((mod) => [mod.remoteId, mod.status])).toEqual([
        ["42", ModStatus.Installed],
      ]);
    expect(
      state.profiles[secondaryProfileId].mods.map((mod) => [
        mod.remoteId,
        mod.selectedDownloads,
      ]),
    ).toEqual([["43", [base]]]);
  });
});
