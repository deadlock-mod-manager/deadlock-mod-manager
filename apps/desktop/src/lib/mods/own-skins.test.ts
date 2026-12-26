import { beforeEach, describe, expect, it, mock } from "bun:test";
import type { SwapProfile } from "@/hooks/use-unattended-mod-swap";
import { toIsoString } from "@/lib/launch-health/client-fingerprint";
import { placeholderModFromManifest } from "@/lib/store/utils/manifest-install-state";
import { type LocalMod, ModStatus } from "@/types/mods";
import { createProfileId, DEFAULT_PROFILE_ID } from "@/types/profiles";

mock.module("@/lib/analytics", () => ({ analytics: {} }));
mock.module("@/lib/plugins", () => ({ getPlugins: () => [] }));

const { heroesToRestore, replaceOwnSkinsWith, restoreOwnSkins } =
  await import("./own-skins");
const { usePersistedStore } = await import("@/lib/store");

const PROFILE: SwapProfile = { id: DEFAULT_PROFILE_ID, folder: null };

const file = (path: string) => ({
  name: path,
  path,
  size: 1,
  is_selected: false,
  archive_name: "skin.zip",
});

const skin = (
  remoteId: string,
  status = ModStatus.Downloaded,
  extra: Partial<LocalMod> = {},
): LocalMod => ({
  ...placeholderModFromManifest(
    remoteId,
    {
      enabled: false,
      shard: 0,
      currentVpks: [],
      disabledVpks: [],
      originalVpkNames: [],
    },
    [],
  ),
  category: "Skins",
  hero: "Haze",
  installedFileTree: { files: [], total_files: 0, has_multiple_files: false },
  ...extra,
  status,
});

const setStatus = (remoteId: string, status: ModStatus) =>
  usePersistedStore.setState(({ localMods }) => ({
    localMods: localMods.map((mod) =>
      mod.remoteId === remoteId ? { ...mod, status } : mod,
    ),
  }));

const rolled = skin("rolled", ModStatus.Installed);

const setUp = (mods: LocalMod[], saved: string[]) =>
  usePersistedStore.setState({
    activeProfileId: DEFAULT_PROFILE_ID,
    isSwitching: false,
    localMods: mods,
    hiddenHeroMods: {},
    friendSkinRecords: [],
    skinRandomizerEnabled: false,
    shuffleHeroes: {},
    randomizerSkins: {},
    randomizerDefaultHeroes: {},
    ownSkins: { [DEFAULT_PROFILE_ID]: { Haze: saved } },
    outdatedMods: {},
  });

const wornSkins = () =>
  usePersistedStore
    .getState()
    .localMods.filter((mod) => mod.status === ModStatus.Installed)
    .map((mod) => mod.remoteId);

const savedForHaze = () =>
  usePersistedStore.getState().ownSkins[DEFAULT_PROFILE_ID]?.Haze;

type Swap = Parameters<typeof restoreOwnSkins>[0];

const restore = (swap: Partial<Swap> = {}) =>
  restoreOwnSkins(
    {
      uninstallMod: async (mod) => {
        setStatus(mod.remoteId, ModStatus.Downloaded);
        return true;
      },
      installMod: async (mod) => {
        setStatus(mod.remoteId, ModStatus.Installed);
        return true;
      },
      ...swap,
    },
    PROFILE,
    "Haze",
  );

describe("restoreOwnSkins", () => {
  beforeEach(() => setUp([rolled, skin("own")], ["own"]));

  it("allows only the skins that were worn together to share files", async () => {
    setUp([rolled, skin("own"), skin("gun")], ["own", "gun"]);
    const keptWith: Record<string, string[] | undefined> = {};
    await restore({
      installMod: async (mod, _tree, { keepBothWith }) => {
        keptWith[mod.remoteId] = keepBothWith;
        return true;
      },
    });
    expect(keptWith).toEqual({ own: ["gun"], gun: ["own"] });
  });

  it("keeps the record when the skin can't go on, so a launch tries again", async () => {
    expect(await restore({ installMod: async () => false })).toBe("failed");
    expect(savedForHaze()).toEqual(["own"]);
    expect(await restore()).toBe("restored");
    expect(wornSkins()).toEqual(["own"]);
  });

  it("takes nothing off when a skin would need the user to pick files", async () => {
    const needsPick = {
      files: [file("a.vpk"), file("b.vpk")],
      total_files: 2,
      has_multiple_files: true,
    };
    setUp(
      [
        rolled,
        skin("own", ModStatus.Downloaded, { installedFileTree: needsPick }),
      ],
      ["own"],
    );
    expect(await restore()).toBe("failed");
    expect(wornSkins()).toEqual(["rolled"]);
  });

  it("waits while a friend's skin is on", async () => {
    usePersistedStore.setState({
      friendSkinRecords: [
        {
          profileId: DEFAULT_PROFILE_ID,
          heroKey: "Haze",
          memberId: "alice",
          placedRemoteId: "rolled",
          displacedRemoteIds: [],
          state: "settled",
        },
      ],
    });
    expect(await restore()).toBe("skipped");
    expect(wornSkins()).toEqual(["rolled"]);
    expect(savedForHaze()).toEqual(["own"]);
  });

  it("waits for a saved skin that is downloading again", async () => {
    setStatus("own", ModStatus.Downloading);
    expect(await restore()).toBe("skipped");
    expect(wornSkins()).toEqual(["rolled"]);
    expect(savedForHaze()).toEqual(["own"]);
  });

  it("goes back to the default look when every saved skin was deleted", async () => {
    setUp([rolled], ["deleted"]);
    expect(await restore()).toBe("restored");
    expect(wornSkins()).toEqual([]);
  });

  it("leaves off a saved skin whose files crash the game", async () => {
    const own = skin("own");
    setUp([rolled, own, skin("gun")], ["own", "gun"]);
    usePersistedStore.setState({
      outdatedMods: {
        own: {
          mod: {
            remoteId: "own",
            name: "own",
            downloadedAt: toIsoString(own.downloadedAt),
            variant: null,
            enabledAt: null,
          },
          resourcePath: "panorama/layout/hud.vxml_c",
          evidence: { kind: "unreadable" },
        },
      },
    });
    expect(await restore()).toBe("restored");
    expect(wornSkins()).toEqual(["gun"]);
  });

  it.each([
    ["another profile is active", { activeProfileId: createProfileId("b") }],
    ["the profile is being switched", { isSwitching: true }],
  ])("stops before installing once %s", async (_when, change) => {
    const installed: string[] = [];
    const result = await restore({
      uninstallMod: async () => {
        usePersistedStore.setState(change);
        return true;
      },
      installMod: async (mod) => {
        installed.push(mod.remoteId);
        return true;
      },
    });
    expect(result).toBe("stopped");
    expect(installed).toEqual([]);
    expect(savedForHaze()).toEqual(["own"]);
  });
});

describe("a saved skin", () => {
  const shuffling = {
    skinRandomizerEnabled: true,
    randomizerSkins: { rolled: true, own: true },
  } as const;

  beforeEach(() => setUp([rolled, skin("own")], ["own"]));

  it("is due only once Shuffle stops rolling the hero", () => {
    usePersistedStore.setState(shuffling);
    expect(heroesToRestore(usePersistedStore.getState())).toEqual([]);
    usePersistedStore.setState({ shuffleHeroes: { Haze: false } });
    expect(heroesToRestore(usePersistedStore.getState())).toEqual(["Haze"]);
    usePersistedStore.setState({
      shuffleHeroes: {},
      skinRandomizerEnabled: false,
    });
    expect(heroesToRestore(usePersistedStore.getState())).toEqual(["Haze"]);
  });

  it("gives way to a skin the user turns on, except while Shuffle rolls", () => {
    usePersistedStore.setState(shuffling);
    replaceOwnSkinsWith(skin("new"));
    expect(savedForHaze()).toEqual(["own"]);
    usePersistedStore.setState({ skinRandomizerEnabled: false });
    replaceOwnSkinsWith(skin("new"));
    expect(savedForHaze()).toBeUndefined();
  });
});
