import { beforeEach, describe, expect, it, mock } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { SquadsHudCheck } from "@/types/generated/SquadsHudCheck";
import { type LocalMod, ModStatus } from "@/types/mods";
import {
  createProfileId,
  DEFAULT_PROFILE_ID,
  type ModProfile,
  type VpkManifest,
} from "@/types/profiles";

const toastWarning = mock((_message: string) => undefined);
const toastInfo = mock((_message: string) => undefined);
mock.module("@deadlock-mods/ui/components/sonner", () => ({
  toast: Object.assign(() => undefined, {
    success: () => undefined,
    error: () => undefined,
    info: toastInfo,
    warning: toastWarning,
  }),
}));
mock.module("@/lib/plugins", () => ({ getPlugins: () => [] }));
const actualI18n = await import("react-i18next");
mock.module("react-i18next", () => ({
  ...actualI18n,
  useTranslation: () => ({
    t: (key: string, values?: { mods?: string }) =>
      values?.mods ? `${key}:${values.mods}` : key,
  }),
}));

type Args = {
  modId?: string;
  profileFolder?: string | null;
  modOrderData?: Array<[string, string[], number]>;
};
type Reply =
  | boolean
  | SquadsHudCheck
  | { manifest: VpkManifest; files: [] }
  | []
  | null;
type Calls = Array<[string, Args | undefined]>;
const emptyManifest = (): VpkManifest => ({ version: 1, mods: {} });
const world = {
  running: false,
  check: null as SquadsHudCheck | null,
  manifest: emptyManifest(),
  fail: new Set<string>(),
  calls: [] as Calls,
};
const invoke = mock(async (command: string, args?: Args): Promise<Reply> => {
  world.calls.push([command, args]);
  if (world.fail.has(command)) throw { kind: "io", message: command };
  if (command === "is_game_running") return world.running;
  if (command === "check_squads_hud") return world.check;
  if (command === "get_profile_vpk_snapshot") {
    return { manifest: world.manifest, files: [] };
  }
  if (command === "reorder_mods_by_remote_id") return [];
  const target = args?.modId ? world.manifest.mods[args.modId] : undefined;
  if (command === "uninstall_mod" && target) target.enabled = false;
  if (command === "purge_mod" && args?.modId) {
    delete world.manifest.mods[args.modId];
  }
  return null;
});
const actualCore = await import("@tauri-apps/api/core");
mock.module("@tauri-apps/api/core", () => ({ ...actualCore, invoke }));
const actualEvent = await import("@tauri-apps/api/event");
mock.module("@tauri-apps/api/event", () => ({
  ...actualEvent,
  listen: async () => () => undefined,
}));

const tauriCommands = await import("@/lib/tauri-commands");
mock.module("@/lib/tauri-commands", () => ({
  ...tauriCommands,
  isGameRunning: async () => !!(await invoke("is_game_running")),
  getProfileVpkSnapshot: (profileFolder: string | null) =>
    invoke("get_profile_vpk_snapshot", { profileFolder }),
}));

const { usePersistedStore } = await import("@/lib/store");
const { SQUADS_HUD_LINK } = await import("@/lib/constants");

const modFor = (remoteId: string, status: ModStatus): LocalMod => ({
  id: remoteId,
  remoteId,
  name: `Mod ${remoteId}`,
  description: null,
  remoteUrl: `https://gamebanana.com/mods/${remoteId}`,
  category: "Skins",
  likes: 0,
  author: "Fixture",
  modAuthorId: null,
  downloadable: true,
  remoteAddedAt: new Date(0),
  remoteUpdatedAt: new Date(0),
  tags: [],
  images: [],
  hero: null,
  isAudio: false,
  isMap: false,
  audioUrl: null,
  downloadCount: 0,
  isNSFW: false,
  isObsolete: false,
  isBlacklisted: false,
  blacklistReason: null,
  blacklistedAt: null,
  blacklistedBy: null,
  filesUpdatedAt: null,
  metadata: null,
  dependencies: null,
  overrides: null,
  createdAt: null,
  updatedAt: null,
  status,
});

const hudMod = (remoteId: string, status = ModStatus.Downloaded): LocalMod => ({
  ...modFor(remoteId, status),
  name: "Squads icon HUD",
  remoteUrl: SQUADS_HUD_LINK,
});

let added = 0;
const processMod = mock(async () => {
  added++;
  const remoteId = `local-hud-${added}`;
  usePersistedStore
    .getState()
    .addLocalMod(hudMod(remoteId), { status: ModStatus.Downloaded });
  return remoteId;
});
mock.module("@/hooks/use-mod-processor", () => ({
  useModProcessor: () => ({ processMod }),
}));
const performInstall = mock(async (mod: LocalMod) => {
  world.manifest.mods[mod.remoteId] = entry(1, `${mod.remoteId}.vpk`);
  const store = usePersistedStore.getState();
  store.setModStatus(mod.remoteId, ModStatus.Installed);
  store.setModEnabledInCurrentProfile(mod.remoteId, true);
});
mock.module("@/hooks/use-install-action", () => ({
  useInstallAction: () => ({ performInstall }),
}));

const { useSquadsHudLaunch } = await import("./use-squads-hud");
const {
  cleanUpSquadsHud,
  claimSquadsHudForLaunch,
  removeSquadsHud,
  scheduleSquadsHudCleanup,
} = await import("@/lib/squads/squads-hud-library");
const { useLaunchProgress } = await import("@/lib/launch-progress");

const current: SquadsHudCheck = {
  base: "current",
  libraryCopyCurrent: true,
  hudMods: [],
};

function entry(shard: number, pak: string) {
  return {
    enabled: true,
    shard,
    currentVpks: [pak],
    disabledVpks: [],
    originalVpkNames: [],
  };
}

const profile = (id: string, mods: LocalMod[]): ModProfile => ({
  id: createProfileId(id),
  name: id,
  createdAt: new Date(0),
  enabledMods: Object.fromEntries(
    mods
      .filter((mod) => mod.status === ModStatus.Installed)
      .map((mod) => [
        mod.remoteId,
        { remoteId: mod.remoteId, enabled: true, lastModified: new Date(0) },
      ]),
  ),
  isDefault: id === DEFAULT_PROFILE_ID,
  folderName: id === DEFAULT_PROFILE_ID ? null : id,
  mods,
});

/** The active profile holds `mods`; `other` is a second profile. */
const setProfiles = (mods: LocalMod[], other: LocalMod[] = []) => {
  const active = profile(DEFAULT_PROFILE_ID, mods);
  const second = profile("second", other);
  usePersistedStore.setState({
    activeProfileId: active.id,
    localMods: mods,
    profiles: { [active.id]: active, [second.id]: second },
  });
};

const hudsInActiveProfile = () =>
  usePersistedStore
    .getState()
    .localMods.filter((mod) => mod.remoteUrl === SQUADS_HUD_LINK);

const commands = () => world.calls.map(([command]) => command);

const prepare = () => {
  const hooks: ReturnType<typeof useSquadsHudLaunch>[] = [];
  const Probe = () => {
    hooks.push(useSquadsHudLaunch());
    return null;
  };
  renderToStaticMarkup(<Probe />);
  const run = hooks[0];
  if (!run) throw new Error("useSquadsHudLaunch did not render");
  return run(null);
};

beforeEach(() => {
  world.running = false;
  world.check = current;
  world.manifest = emptyManifest();
  world.fail = new Set();
  world.calls = [];
  added = 0;
  for (const fn of [
    processMod,
    performInstall,
    toastWarning,
    toastInfo,
    invoke,
  ]) {
    fn.mockClear();
  }
  usePersistedStore.setState((state) => ({
    hotSwapEnabled: true,
    squadsIconHud: true,
    experimentalFeatures: { ...state.experimentalFeatures, squads: true },
  }));
  useLaunchProgress.setState({ inFlight: null, progress: null });
  setProfiles([]);
});

describe("useSquadsHudLaunch", () => {
  it("adds and enables the HUD once, and a second launch leaves it alone", async () => {
    await prepare();
    expect(processMod).toHaveBeenCalledTimes(1);
    expect(performInstall).toHaveBeenCalledTimes(1);

    await prepare();
    expect(processMod).toHaveBeenCalledTimes(1);
    expect(performInstall).toHaveBeenCalledTimes(1);
    expect(hudsInActiveProfile()).toHaveLength(1);
  });

  it("adds it to a profile switched to, even when another profile has it", async () => {
    setProfiles([], [hudMod("local-other", ModStatus.Installed)]);

    await prepare();

    expect(processMod).toHaveBeenCalledTimes(1);
    expect(hudsInActiveProfile()).toHaveLength(1);
  });

  it("disables an enabled HUD after a game update and says why", async () => {
    setProfiles([hudMod("local-hud", ModStatus.Installed)]);
    world.manifest.mods["local-hud"] = entry(1, "pak01_dir.vpk");
    world.check = { ...current, base: "changed" };

    await prepare();

    expect(commands()).toContain("uninstall_mod");
    const state = usePersistedStore.getState();
    expect(state.localMods[0]?.status).toBe(ModStatus.Downloaded);
    expect(state.isModEnabledInCurrentProfile("local-hud")).toBe(false);
    expect(toastWarning).toHaveBeenCalledWith(
      "squads.advanced.iconHud.outdated",
    );
    expect(performInstall).not.toHaveBeenCalled();
  });

  it("stops the launch when a stale HUD can't be turned off", async () => {
    setProfiles([hudMod("local-hud", ModStatus.Installed)]);
    world.manifest.mods["local-hud"] = entry(1, "pak01_dir.vpk");
    world.check = null;
    world.fail.add("uninstall_mod");

    await expect(prepare()).rejects.toBeDefined();
  });

  it("removes it once next-match skins are off, and stops the launch if that fails", async () => {
    usePersistedStore.setState({ hotSwapEnabled: false });
    setProfiles([hudMod("local-hud", ModStatus.Installed)]);
    world.fail.add("purge_mod");
    await expect(prepare()).rejects.toBeDefined();

    world.fail.clear();
    await prepare();
    expect(commands()).not.toContain("check_squads_hud");
    expect(hudsInActiveProfile()).toHaveLength(0);
  });

  it("removes it once the Squads switch is off, even with next-match skins on", async () => {
    usePersistedStore.setState((state) => ({
      experimentalFeatures: { ...state.experimentalFeatures, squads: false },
    }));
    setProfiles([hudMod("local-hud", ModStatus.Installed)]);

    await prepare();
    expect(commands()).not.toContain("check_squads_hud");
    expect(hudsInActiveProfile()).toHaveLength(0);
  });

  it("only probes the game when the Squads switch is off and no HUD is in the library", async () => {
    usePersistedStore.setState((state) => ({
      experimentalFeatures: { ...state.experimentalFeatures, squads: false },
    }));
    setProfiles([]);

    const finish = await prepare();
    await finish();
    expect(commands()).toEqual(["is_game_running"]);
    expect(processMod).not.toHaveBeenCalled();
  });

  it("writes nothing while the game runs", async () => {
    world.running = true;
    await prepare();
    expect(commands()).toEqual(["is_game_running"]);
    expect(processMod).not.toHaveBeenCalled();
  });

  it("moves the HUD last and names a mod whose HUD layout wins", async () => {
    const other = modFor("hud-overhaul", ModStatus.Installed);
    setProfiles([hudMod("local-hud", ModStatus.Installed), other]);
    world.manifest = {
      version: 1,
      mods: {
        "local-hud": entry(1, "pak01_dir.vpk"),
        "hud-overhaul": entry(1, "pak02_dir.vpk"),
      },
    };
    world.check = { ...current, hudMods: ["hud-overhaul"] };

    const finish = await prepare();
    expect(commands()).not.toContain("reorder_mods_by_remote_id");
    await finish();

    const reorder = world.calls.find(
      ([command]) => command === "reorder_mods_by_remote_id",
    );
    expect(reorder?.[1]?.modOrderData).toEqual([
      ["hud-overhaul", [], 0],
      ["local-hud", [], 1],
    ]);
    expect(toastInfo).toHaveBeenCalledWith(
      "squads.advanced.iconHud.overridden:Mod hud-overhaul",
    );
  });
});

describe("useSquadsHudLaunch, from the review", () => {
  const hudEntry = () => entry(1, "pak01_dir.vpk");

  it("decides enabled from the profile manifest, not the store", async () => {
    // The store says enabled; the manifest, which the game reads, says not.
    setProfiles([hudMod("local-hud", ModStatus.Installed)]);
    world.manifest.mods["local-hud"] = { ...hudEntry(), enabled: false };
    await prepare();
    expect(performInstall).toHaveBeenCalledTimes(1);

    // The store says disabled; the manifest says the game loads it.
    performInstall.mockClear();
    setProfiles([hudMod("local-hud", ModStatus.Downloaded)]);
    world.manifest.mods["local-hud"] = hudEntry();
    world.check = { ...current, base: "changed" };
    await prepare();
    expect(commands()).toContain("uninstall_mod");
    expect(world.manifest.mods["local-hud"]?.enabled).toBe(false);
  });

  it("never adds it back once the user turned the icon HUD off", async () => {
    usePersistedStore.setState({ squadsIconHud: false });
    setProfiles([hudMod("local-hud", ModStatus.Downloaded)]);

    await prepare();
    await prepare();

    expect(processMod).not.toHaveBeenCalled();
    expect(performInstall).not.toHaveBeenCalled();
    expect(commands()).not.toContain("check_squads_hud");
    expect(hudsInActiveProfile()).toHaveLength(0);
  });

  it("keeps one copy and removes the duplicates before planning", async () => {
    setProfiles([
      hudMod("local-a", ModStatus.Installed),
      hudMod("local-b", ModStatus.Installed),
      hudMod("local-c"),
    ]);
    world.manifest.mods["local-a"] = hudEntry();

    await prepare();

    const purged = world.calls
      .filter(([command]) => command === "purge_mod")
      .map(([, args]) => args?.modId);
    expect(purged).toEqual(["local-b", "local-c"]);
    expect(hudsInActiveProfile().map((mod) => mod.remoteId)).toEqual([
      "local-a",
    ]);
    expect(processMod).not.toHaveBeenCalled();
  });

  it("still turns a stale HUD off when the game probe fails, and adds nothing", async () => {
    setProfiles([hudMod("local-hud", ModStatus.Installed)]);
    world.manifest.mods["local-hud"] = hudEntry();
    world.fail.add("is_game_running");

    await prepare();

    expect(commands()).toContain("uninstall_mod");
    expect(commands()).not.toContain("check_squads_hud");
    expect(toastWarning).toHaveBeenCalledWith(
      "squads.advanced.iconHud.unchecked",
    );

    setProfiles([]);
    await prepare();
    expect(processMod).not.toHaveBeenCalled();
  });

  it("turns the HUD off for the launch, without the override notice, when it can't go last", async () => {
    const other = modFor("hud-overhaul", ModStatus.Installed);
    setProfiles([hudMod("local-hud", ModStatus.Installed), other]);
    world.manifest = {
      version: 1,
      mods: {
        "local-hud": hudEntry(),
        "hud-overhaul": entry(1, "pak02_dir.vpk"),
      },
    };
    world.check = { ...current, hudMods: ["hud-overhaul"] };
    world.fail.add("reorder_mods_by_remote_id");

    await (
      await prepare()
    )();

    expect(world.manifest.mods["local-hud"]?.enabled).toBe(false);
    expect(toastInfo).not.toHaveBeenCalled();
  });

  it("stops the launch when the HUD can neither go last nor be turned off", async () => {
    setProfiles([hudMod("local-hud", ModStatus.Installed)]);
    world.manifest = {
      version: 1,
      mods: {
        "local-hud": hudEntry(),
        other: entry(1, "pak02_dir.vpk"),
      },
    };
    const finish = await prepare();
    world.fail.add("reorder_mods_by_remote_id");
    world.fail.add("uninstall_mod");

    await expect(finish()).rejects.toBeDefined();
  });
});

describe("cleanUpSquadsHud", () => {
  const purgedIds = () =>
    world.calls
      .filter(([command]) => command === "purge_mod")
      .map(([, args]) => args?.modId);

  it("takes the HUD out of every profile once the game closes, not on a poll after a launch", async () => {
    setProfiles(
      [hudMod("local-a", ModStatus.Installed)],
      [hudMod("local-b", ModStatus.Installed)],
    );

    // A launch prepared the HUD; later cycles before the game closes keep it.
    claimSquadsHudForLaunch();
    await cleanUpSquadsHud();
    expect(purgedIds()).toEqual([]);

    scheduleSquadsHudCleanup();
    await cleanUpSquadsHud();
    expect(purgedIds()).toEqual(["local-a", "local-b"]);

    // Done until the game closes again.
    world.calls = [];
    setProfiles([hudMod("local-c", ModStatus.Installed)]);
    await cleanUpSquadsHud();
    expect(purgedIds()).toEqual([]);
  });

  it("waits while a launch or the game runs, and tries when the probe fails", async () => {
    setProfiles([hudMod("local-a", ModStatus.Installed)]);
    scheduleSquadsHudCleanup();

    useLaunchProgress.setState({ inFlight: 7 });
    await cleanUpSquadsHud();
    useLaunchProgress.setState({ inFlight: null });
    world.running = true;
    await cleanUpSquadsHud();
    expect(purgedIds()).toEqual([]);

    world.running = false;
    world.fail.add("is_game_running");
    await cleanUpSquadsHud();
    expect(purgedIds()).toEqual(["local-a"]);
  });

  it("retries a copy it could not remove", async () => {
    setProfiles([hudMod("local-a", ModStatus.Installed)]);
    scheduleSquadsHudCleanup();
    world.fail.add("purge_mod");
    await cleanUpSquadsHud();

    world.fail.clear();
    await cleanUpSquadsHud();
    expect(hudsInActiveProfile()).toHaveLength(0);
  });

  it("removes a HUD that is not wanted on any cycle", async () => {
    setProfiles([hudMod("local-a", ModStatus.Installed)]);
    claimSquadsHudForLaunch();
    usePersistedStore.setState({ squadsIconHud: false });

    await cleanUpSquadsHud();

    expect(purgedIds()).toEqual(["local-a"]);
  });
});

describe("removeSquadsHud", () => {
  it("takes the HUD out of every profile while the game is closed", async () => {
    setProfiles(
      [hudMod("local-a", ModStatus.Installed)],
      [hudMod("local-b", ModStatus.Installed)],
    );

    await removeSquadsHud();

    const purged = world.calls
      .filter(([command]) => command === "purge_mod")
      .map(([, args]) => [args?.modId, args?.profileFolder]);
    expect(purged).toEqual([
      ["local-a", null],
      ["local-b", "second"],
    ]);
    const { profiles } = usePersistedStore.getState();
    for (const { mods } of Object.values(profiles)) {
      expect(mods.some((mod) => mod.remoteUrl === SQUADS_HUD_LINK)).toBe(false);
    }
  });

  it("writes nothing while the game runs", async () => {
    setProfiles([hudMod("local-a", ModStatus.Installed)]);
    world.running = true;

    await removeSquadsHud();

    expect(commands()).toEqual(["is_game_running"]);
  });
});

describe("removeSquadsHud, duplicates and probe errors", () => {
  it("removes every copy, and still tries when the game probe fails", async () => {
    setProfiles([
      hudMod("local-a", ModStatus.Installed),
      hudMod("local-b", ModStatus.Installed),
    ]);
    world.fail.add("is_game_running");

    await removeSquadsHud();

    expect(hudsInActiveProfile()).toHaveLength(0);
  });
});
