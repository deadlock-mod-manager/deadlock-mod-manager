import { describe, expect, it, mock } from "bun:test";
import type { Loadout, LoadoutMod } from "@deadlock-mods/shared";
import type { QueryKey } from "@tanstack/react-query";
import { ModCategory } from "@/lib/constants";
import { placeholderModFromManifest } from "@/lib/store/utils/manifest-install-state";
import { type LocalMod, type ModDownloadItem, ModStatus } from "@/types/mods";
import type { VpkManifestEntry } from "@/types/profiles";

mock.module("@/lib/plugins", () => ({ getPlugins: () => [] }));
mock.module("@/hooks/use-install-with-collection", () => ({
  default: () => undefined,
}));
mock.module("@/lib/sync/use-sync-auth", () => ({
  subscribeSyncLoginResults: () => () => undefined,
  syncLoginStatusQuery: (origin: string) => ({
    queryKey: ["sync", "login-status", origin],
  }),
  useSyncLogout: () => undefined,
}));
mock.module("@deadlock-mods/ui/components/sonner", () => ({
  toast: Object.assign(() => undefined, {
    success: () => undefined,
    error: () => undefined,
    info: () => undefined,
    warning: () => undefined,
    dismiss: () => undefined,
  }),
}));
const actualClient = await import("@/lib/client");
const invalidated: QueryKey[] = [];
mock.module("@/lib/client", () => ({
  ...actualClient,
  queryClient: {
    fetchQuery: async () => ({ signedIn: true }),
    invalidateQueries: async ({ queryKey }: { queryKey: QueryKey }) => {
      invalidated.push(queryKey);
    },
  },
}));

const installedVpks = [
  "pak14-minajaeflare_dir.vpk",
  "pak14-minajaeflare-alt-makeup-60a3a_dir.vpk",
  "pak14-minajaeflare-alt-hair_dir.vpk",
];
const entry: VpkManifestEntry = {
  enabled: true,
  shard: 0,
  currentVpks: installedVpks,
  disabledVpks: [],
  originalVpkNames: installedVpks,
};

const { loadoutInput, syncLoadout } = await import("./use-publish-loadout");
const { buildLoadout } = await import("./build-loadout");
const { useHotSwapStatus } = await import("./hot-swap");
const { usePersistedStore } = await import("@/lib/store");

const file = (name: string): ModDownloadItem => ({
  name,
  url: `https://files.example/${name}`,
  size: 1,
  createdAt: null,
  updatedAt: null,
  md5Checksum: null,
});

const archives = [
  "minajaeflare.zip",
  "minajaeflare_alt_makeup_60a3a.zip",
  "minajaeflare_alt_hair.zip",
];

const jiraiKei = (selected: readonly string[]): LocalMod => ({
  ...placeholderModFromManifest("42", entry, installedVpks),
  category: ModCategory.SKINS,
  heroOverride: "Mina",
  status: ModStatus.Installed,
  downloads: archives.map(file),
  selectedDownloads: selected.map(file),
  installedFileTree: {
    files: installedVpks.map((name, index) => ({
      name,
      path: name,
      size: 1,
      is_selected: true,
      archive_name: archives[index],
    })),
    total_files: installedVpks.length,
    has_multiple_files: true,
  },
});

const publishedMods = async (
  mod: LocalMod,
  squadsOn = true,
): Promise<LoadoutMod[]> => {
  const { activeProfileId, profiles, experimentalFeatures } =
    usePersistedStore.getState();
  const profile = profiles[activeProfileId];
  if (!profile) throw new Error("No active profile");
  usePersistedStore.setState({
    experimentalFeatures: { ...experimentalFeatures, squads: squadsOn },
    syncServerUrl: "https://sync.example",
    shareSkins: true,
    localMods: [mod],
    profiles: { ...profiles, [activeProfileId]: { ...profile, mods: [mod] } },
  });
  usePersistedStore.getState().setModEnabledInCurrentProfile("42", true);
  const published: Loadout[] = [];
  await syncLoadout(new Map(), async ({ loadout }) => {
    published.push(loadout);
  });
  return published.flatMap((loadout) =>
    loadout.heroes.flatMap((hero) => hero.mods),
  );
};

describe("syncLoadout", () => {
  it("publishes exactly the variants the user ticked, whatever VPKs are installed", async () => {
    expect(
      await publishedMods(jiraiKei(["minajaeflare_alt_makeup_60a3a.zip"])),
    ).toEqual([
      {
        remoteId: "42",
        submissionType: "mod",
        selectedFiles: ["minajaeflare_alt_makeup_60a3a.zip"],
      },
    ]);
  });

  it("refreshes the squads list once the loadout is published, so the own row shows it", async () => {
    invalidated.length = 0;
    await publishedMods(jiraiKei([]));

    expect(invalidated).toEqual([["sync", "squads", "https://sync.example"]]);
  });

  it("publishes no file list when the user ticked none", async () => {
    expect(await publishedMods(jiraiKei([]))).toEqual([
      { remoteId: "42", submissionType: "mod" },
    ]);
  });

  it("publishes nothing while the Squads switch is off", async () => {
    expect(await publishedMods(jiraiKei([]), false)).toEqual([]);
  });
});

describe("loadoutInput with a skin picked in game", () => {
  const skin = (remoteId: string, status: ModStatus): LocalMod => ({
    ...jiraiKei([]),
    remoteId,
    status,
    selectedDownloads: [],
    installedFileTree: undefined,
  });

  const publishedSkins = () =>
    buildLoadout(loadoutInput(usePersistedStore.getState())).loadout.heroes.map(
      (hero) => `${hero.heroKey}=${hero.mods.map((mod) => mod.remoteId)}`,
    );

  const setUp = (hotSwapEnabled: boolean, squadsOn = true) => {
    const { activeProfileId, profiles, experimentalFeatures } =
      usePersistedStore.getState();
    const profile = profiles[activeProfileId];
    if (!profile) throw new Error("No active profile");
    const mods = [
      skin("42", ModStatus.Installed),
      skin("43", ModStatus.Downloaded),
    ];
    useHotSwapStatus.setState({ status: null });
    usePersistedStore.setState({
      experimentalFeatures: { ...experimentalFeatures, squads: squadsOn },
      localMods: mods,
      profiles: { ...profiles, [activeProfileId]: { ...profile, mods } },
      friendSkinRecords: [],
      hotSwapEnabled,
      ownSkinPicks: [
        { profileId: activeProfileId, heroKey: "Mina", remoteId: "43" },
      ],
    });
    usePersistedStore.getState().setModEnabledInCurrentProfile("42", true);
    return activeProfileId;
  };

  it("publishes the pick right away only with the next-match option on", () => {
    setUp(false);
    expect(publishedSkins()).toEqual(["Mina=42"]);

    setUp(true, false);
    expect(publishedSkins()).toEqual(["Mina=42"]);

    setUp(true);
    expect(publishedSkins()).toEqual(["Mina=43"]);
  });

  it("publishes what the hero wears when the next match leaves the pick out", () => {
    setUp(true);
    useHotSwapStatus.setState({ status: { kind: "failed" } });
    expect(publishedSkins()).toEqual(["Mina=42"]);
    useHotSwapStatus.setState({ status: null });
  });

  it("keeps publishing the pick through the swap at game close and after it is dropped", () => {
    const profileId = setUp(true);
    const state = usePersistedStore.getState();
    useHotSwapStatus.setState({
      status: {
        kind: "applied",
        heroes: ["Mina"],
        at: 1,
        hideout: { kind: "ready" },
      },
    });
    expect(publishedSkins()).toEqual(["Mina=43"]);
    useHotSwapStatus.setState({ status: { kind: "removing" } });
    expect(publishedSkins()).toEqual(["Mina=43"]);
    // A removal that worked at close clears the status before the swap.
    useHotSwapStatus.setState({ status: null });

    state.setModStatus("42", ModStatus.Downloaded);
    expect(publishedSkins()).toEqual(["Mina=43"]);
    state.setModStatus("43", ModStatus.Installed);
    state.setModEnabledInCurrentProfile("43", true);
    expect(publishedSkins()).toEqual(["Mina=43"]);
    state.dropOwnSkinPicks([{ profileId, heroKey: "Mina", remoteId: "43" }]);
    expect(publishedSkins()).toEqual(["Mina=43"]);
  });
});
