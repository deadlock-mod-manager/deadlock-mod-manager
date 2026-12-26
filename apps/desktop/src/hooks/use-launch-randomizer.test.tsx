import { beforeEach, describe, expect, it, mock } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { toIsoString } from "@/lib/launch-health/client-fingerprint";
import { placeholderModFromManifest } from "@/lib/store/utils/manifest-install-state";
import { type LocalMod, ModStatus } from "@/types/mods";
import { DEFAULT_PROFILE_ID } from "@/types/profiles";

mock.module("@/lib/analytics", () => ({ analytics: {} }));
mock.module("@deadlock-mods/ui/components/sonner", () => ({
  toast: { warning: () => undefined },
}));
mock.module("@/lib/plugins", () => ({ getPlugins: () => [] }));
mock.module("@/lib/mods/sync-installed-vpks", () => ({
  syncInstalledVpksFromManifest: async () => undefined,
}));
const actualTauri = await import("@/lib/tauri-commands");
mock.module("@/lib/tauri-commands", () => ({
  ...actualTauri,
  getProfileVpkSnapshot: async () => ({ manifest: { mods: {} }, files: [] }),
}));

const { usePersistedStore } = await import("@/lib/store");
const actualStorage = await import("@/lib/store/storage");

const events: string[] = [];
let saveWorks = true;
const savedForHaze = () =>
  usePersistedStore.getState().ownSkins[DEFAULT_PROFILE_ID]?.Haze;
const wear = (remoteId: string, status: ModStatus) =>
  usePersistedStore.setState(({ localMods }) => ({
    localMods: localMods.map((mod) =>
      mod.remoteId === remoteId ? { ...mod, status } : mod,
    ),
  }));

mock.module("@/lib/store/storage", () => ({
  ...actualStorage,
  flushPendingWrites: async () => {
    events.push(`saved ${savedForHaze()?.join()}`);
    return saveWorks;
  },
}));
mock.module("@/hooks/use-unattended-mod-swap", () => ({
  useUnattendedModSwap: () => ({
    uninstallMod: async (mod: LocalMod) => {
      events.push(`off ${mod.remoteId}`);
      wear(mod.remoteId, ModStatus.Downloaded);
      return true;
    },
    installMod: async (mod: LocalMod) => {
      events.push(`on ${mod.remoteId}`);
      wear(mod.remoteId, ModStatus.Installed);
      return true;
    },
  }),
}));

const { useLaunchRandomizer } = await import("./use-launch-randomizer");

const launch = async () => {
  const hooks: ReturnType<typeof useLaunchRandomizer>[] = [];
  const Probe = () => {
    hooks.push(useLaunchRandomizer());
    return null;
  };
  renderToStaticMarkup(<Probe />);
  await hooks[0]?.randomize(new Set());
};

const skin = (remoteId: string, status: ModStatus): LocalMod => ({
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
  status,
  installedFileTree: { files: [], total_files: 0, has_multiple_files: false },
});

describe("Shuffle at launch", () => {
  beforeEach(() => {
    events.length = 0;
    saveWorks = true;
    usePersistedStore.setState({
      localMods: [
        skin("own", ModStatus.Installed),
        skin("other", ModStatus.Downloaded),
      ],
      ownSkins: {},
      outdatedMods: {},
      shuffleHeroes: { Haze: true },
      skinRandomizerEnabled: true,
      randomizerSkins: { own: true, other: true },
      randomizerDefaultHeroes: {},
    });
  });

  it("saves the user's own skin before the first roll takes it off", async () => {
    await launch();
    expect(events).toEqual(["saved own", "off own", "on other"]);
    await launch();
    expect(savedForHaze()).toEqual(["own"]);
  });

  it("changes no files when the user's own skin could not be saved", async () => {
    saveWorks = false;
    await launch();
    expect(events).toEqual(["saved own"]);
  });

  it("never rolls a mod whose files crash the game", async () => {
    const crashed = usePersistedStore
      .getState()
      .localMods.find((mod) => mod.remoteId === "other");
    usePersistedStore.setState({
      outdatedMods: {
        other: {
          mod: {
            remoteId: "other",
            name: "other",
            downloadedAt: toIsoString(crashed?.downloadedAt),
            variant: null,
            enabledAt: null,
          },
          resourcePath: "panorama/layout/hud.vxml_c",
          evidence: { kind: "unreadable" },
        },
      },
    });
    await launch();
    expect(events).toEqual([]);
  });

  it("puts the own skin back instead of rolling once Shuffle is paused", async () => {
    await launch();
    events.length = 0;
    usePersistedStore.setState({ skinRandomizerEnabled: false });
    await launch();
    expect(events).toEqual(["off other", "on own"]);
    expect(savedForHaze()).toBeUndefined();
  });
});
