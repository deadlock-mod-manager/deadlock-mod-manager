import { beforeEach, describe, expect, it, mock } from "bun:test";
import { ModCategory } from "@/lib/constants";
import type { OwnSkinPick } from "@/lib/store/slices/next-match-skins";
import { placeholderModFromManifest } from "@/lib/store/utils/manifest-install-state";
import { type LocalMod, type ModFileTree, ModStatus } from "@/types/mods";
import { createProfileId, type VpkManifestEntry } from "@/types/profiles";
import type { ProvenanceRecord } from "./provenance";
import { dismissedKey } from "./reconcile";
import type { SquadMemberState } from "./reconcile.types";
import { squadOffers } from "./offers";

const PROFILE = createProfileId("default");
const OTHER = createProfileId("other");

const DISABLED: VpkManifestEntry = {
  enabled: false,
  shard: 0,
  currentVpks: [],
  disabledVpks: [],
  originalVpkNames: [],
};

const skin = (
  remoteId: string,
  status: ModStatus,
  usesCriticalPaths = false,
): LocalMod => ({
  ...placeholderModFromManifest(remoteId, DISABLED, []),
  heroOverride: "Haze",
  category: ModCategory.SKINS,
  status,
  usesCriticalPaths,
});

type FakeState = {
  activeProfileId: typeof PROFILE;
  ownSkinPicks: OwnSkinPick[];
  localMods: LocalMod[];
  friendSkinRecords: ProvenanceRecord[];
  dismissed: string[];
};

let state: FakeState;
const calls: string[] = [];
let failingInstalls = new Set<string>();
let gameRunning = false;
let snapshotFails = false;
const kept: string[] = [];
const toasts: string[] = [];
const replacedOwnSkins: string[] = [];
const installedTrees: ModFileTree[] = [];

const store = {
  getState: () => ({
    ...state,
    getActiveProfile: () => undefined,
    dropOwnSkinPicks: (picks: readonly OwnSkinPick[]) => {
      state.ownSkinPicks = state.ownSkinPicks.filter(
        (pick) => !picks.includes(pick),
      );
    },
    dropOwnSkins: (_profileId: typeof PROFILE, hero: string) => {
      replacedOwnSkins.push(hero);
    },
    keepSquadDownload: (remoteId: string) => {
      kept.push(remoteId);
    },
    dropFriendSkinRecord: (record: ProvenanceRecord) => {
      state.friendSkinRecords = state.friendSkinRecords.filter(
        (kept) => kept !== record,
      );
    },
    dismissFriendSkin: (key: string) => {
      state.dismissed.push(key);
    },
  }),
};

mock.module("@/lib/store", () => ({ usePersistedStore: store }));
mock.module("@/lib/tauri-commands", () => ({
  getProfileVpkSnapshot: async () => {
    if (snapshotFails) throw new Error("snapshot");
    return { manifest: undefined };
  },
  isGameRunning: async () => gameRunning,
}));
mock.module("@deadlock-mods/ui/components/sonner", () => ({
  toast: {
    warning: (message: string) => {
      toasts.push(message);
    },
    dismiss: () => undefined,
  },
}));
mock.module("@/lib/i18n", () => ({
  default: { t: (key: string) => key },
}));
mock.module("@/lib/mods/silent-file-tree", () => ({
  dependentsOf: () => [],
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
        !(await snapshot())
          ? null
          : mod.remoteId === "needs-a-pick"
            ? (chosen.get(mod.remoteId) ?? null)
            : { files: [], total_files: 0, has_multiple_files: false },
    };
  },
}));
mock.module("./reception", () => ({
  changingFiles: (unit: () => Promise<void>) => unit(),
  requestReception: async () => null,
}));

const { applyOwnSkinPicks, releaseHeldOffers } =
  await import("./own-skin-picks");
const { listProposals, useSquadProposals } = await import("./proposals");

const swap = {
  uninstallMod: async (mod: LocalMod) => {
    calls.push(`uninstall:${mod.remoteId}`);
    return true;
  },
  installMod: async (mod: LocalMod, tree: ModFileTree) => {
    calls.push(`install:${mod.remoteId}`);
    installedTrees.push(tree);
    return !failingInstalls.has(mod.remoteId);
  },
};

const pick = (
  remoteId: string | null,
  profileId = PROFILE,
  heroKey = "Haze",
): OwnSkinPick => ({ profileId, heroKey, remoteId });

const offering = (memberId: string, ids: string[]): SquadMemberState => ({
  memberId,
  mode: "auto",
  online: true,
  published: {
    revision: 1,
    loadout: {
      version: "1",
      heroes: [
        {
          heroKey: "Haze",
          mods: ids.map((remoteId) => ({ remoteId, submissionType: "mod" })),
        },
      ],
    },
  },
});

const friendRecord: ProvenanceRecord = {
  profileId: PROFILE,
  heroKey: "Haze",
  memberId: "alice",
  placedRemoteId: "friend-haze",
  displacedRemoteIds: ["haze-launch"],
  state: "pending",
};

describe("applyOwnSkinPicks", () => {
  beforeEach(() => {
    calls.length = 0;
    replacedOwnSkins.length = 0;
    installedTrees.length = 0;
    chosen.clear();
    failingInstalls = new Set();
    gameRunning = false;
    kept.length = 0;
    toasts.length = 0;
    releaseHeldOffers([]);
    useSquadProposals.setState({ proposals: new Map() });
    state = {
      activeProfileId: PROFILE,
      ownSkinPicks: [],
      localMods: [
        skin("haze-launch", ModStatus.Installed),
        skin("own-haze", ModStatus.Downloaded),
        skin("needs-a-pick", ModStatus.Downloaded),
        skin("critical", ModStatus.Downloaded, true),
      ],
      friendSkinRecords: [],
      dismissed: [],
    };
  });

  it("puts the pick on as My Mods would and clears every profile's picks", async () => {
    state.ownSkinPicks = [
      pick("own-haze"),
      pick("own-haze", OTHER, "Vindicta"),
    ];

    await applyOwnSkinPicks(swap, () => true);

    expect(calls).toEqual(["uninstall:haze-launch", "install:own-haze"]);
    expect(state.ownSkinPicks).toEqual([]);
    // Picked by the user, a squad download is theirs to keep.
    expect(kept).toEqual(["own-haze"]);
  });

  it("does not install a pick cleared while the profile snapshot was pending", async () => {
    state.ownSkinPicks = [pick("own-haze")];
    const applying = applyOwnSkinPicks(swap, () => true);
    state.ownSkinPicks = [];
    await applying;
    expect(calls).toEqual([]);
  });

  it("takes the hero's skin off for the game's own look and lets no friend skin take it back", async () => {
    state.ownSkinPicks = [pick(null)];
    state.friendSkinRecords = [friendRecord];
    listProposals([
      {
        profileId: PROFILE,
        memberId: "bob",
        memberName: "Bob",
        heroKey: "Haze",
        remoteId: "bob-haze",
        modName: "Bob's Haze",
        replacesOwnSkin: false,
      },
    ]);

    await applyOwnSkinPicks(swap, () => true);

    expect(calls).toEqual(["uninstall:haze-launch"]);
    expect(state.friendSkinRecords).toEqual([]);
    expect(state.dismissed).toEqual([
      dismissedKey("alice", "Haze", "friend-haze"),
      dismissedKey("bob", "Haze", "bob-haze"),
    ]);
  });

  it("keeps the record of a friend's skin the user picks back", async () => {
    state.localMods = [skin("friend-haze", ModStatus.Installed)];
    state.ownSkinPicks = [pick("friend-haze")];
    state.friendSkinRecords = [{ ...friendRecord, state: "settled" }];

    await applyOwnSkinPicks(swap, () => true);
    releaseHeldOffers(squadOffers([offering("alice", ["friend-haze"])]));

    expect(calls).toEqual([]);
    expect(replacedOwnSkins).toEqual(["Haze"]);
    expect(state.friendSkinRecords).toHaveLength(1);
    expect(state.dismissed).toEqual([]);
  });

  it("tries a pick once, putting the previous skin back when it fails", async () => {
    failingInstalls = new Set(["own-haze"]);
    state.ownSkinPicks = [pick("own-haze")];
    state.friendSkinRecords = [friendRecord];

    await applyOwnSkinPicks(swap, () => true);

    expect(calls).toEqual([
      "uninstall:haze-launch",
      "install:own-haze",
      "install:haze-launch",
    ]);
    expect(state.ownSkinPicks).toEqual([]);
    expect(state.friendSkinRecords).toEqual([friendRecord]);
    expect(toasts).toEqual(["wardrobe.pickFailed"]);
  });

  it("keeps the picks a relaunched game stopped for the next close", async () => {
    failingInstalls = new Set(["own-haze"]);
    gameRunning = true;
    state.ownSkinPicks = [pick("own-haze"), pick(null, PROFILE, "Vindicta")];

    await applyOwnSkinPicks(swap, () => true);

    expect(calls).toEqual(["uninstall:haze-launch", "install:own-haze"]);
    expect(state.ownSkinPicks).toEqual([
      pick("own-haze"),
      pick(null, PROFILE, "Vindicta"),
    ]);
    expect(toasts).toEqual([]);
  });

  it("dismisses every friend's offer for a hero dressed at close", async () => {
    state.ownSkinPicks = [pick(null)];

    await applyOwnSkinPicks(swap, () => true);
    releaseHeldOffers(squadOffers([offering("carol", ["carol-haze"])]));
    releaseHeldOffers(squadOffers([offering("dave", ["dave-haze"])]));

    expect(state.dismissed).toEqual([
      dismissedKey("carol", "Haze", "carol-haze"),
    ]);
  });

  it("leaves alone picks that cannot go on without asking", async () => {
    state.ownSkinPicks = [
      pick("needs-a-pick"),
      pick("critical", PROFILE, "Vindicta"),
      pick("gone", PROFILE, "Lash"),
    ];

    await applyOwnSkinPicks(swap, () => true);

    expect(calls).toEqual([]);
    expect(state.ownSkinPicks).toEqual([]);
    // The version chosen in the wardrobe was lost, so the user hears of it.
    expect(toasts).toEqual(["wardrobe.pickFailed"]);
  });

  it("installs the version chosen in the wardrobe", async () => {
    const red: ModFileTree = {
      files: [
        {
          name: "red_dir.vpk",
          path: "red_dir.vpk",
          size: 1,
          is_selected: true,
          archive_name: "mina.zip",
        },
      ],
      total_files: 1,
      has_multiple_files: false,
    };
    chosen.set("needs-a-pick", red);
    state.ownSkinPicks = [pick("needs-a-pick")];

    await applyOwnSkinPicks(swap, () => true);

    expect(calls).toEqual(["uninstall:haze-launch", "install:needs-a-pick"]);
    expect(installedTrees).toEqual([red]);
  });

  it("keeps the picks while the profile cannot be read", async () => {
    state.ownSkinPicks = [pick("own-haze")];
    snapshotFails = true;

    await applyOwnSkinPicks(swap, () => true);
    snapshotFails = false;

    expect(calls).toEqual([]);
    expect(state.ownSkinPicks).toEqual([pick("own-haze")]);
  });

  it("keeps the picks while files may not change", async () => {
    state.ownSkinPicks = [pick("own-haze")];

    await applyOwnSkinPicks(swap, () => false);

    expect(calls).toEqual([]);
    expect(state.ownSkinPicks).toEqual([pick("own-haze")]);
  });
});
