import { beforeEach, describe, expect, it, mock } from "bun:test";
import { MutationObserver, QueryClient } from "@tanstack/react-query";
import * as tauriCore from "@tauri-apps/api/core";
import type { SkinSetBuildResult } from "@/types/generated/SkinSetBuildResult";
import { type LocalMod, ModStatus } from "@/types/mods";
import {
  createProfileId,
  type ModProfile,
  type ProfileId,
  type VpkManifest,
} from "@/types/profiles";

interface InvokeArgs {
  id?: string;
  profileFolder?: string | null;
  modId?: string;
  vpks?: string[];
  sourceVpkPaths?: string[];
  installedVpks?: null;
  isMap?: boolean;
}

interface InvokeCall {
  command: string;
  args: InvokeArgs;
}

const invokeCalls: InvokeCall[] = [];
const manifestsByFolder = new Map<string, VpkManifest>();
let onPurge: ((folder: string | null) => void) | null = null;
let failNextPurge = false;

const emptyManifest = (): VpkManifest => ({
  version: 1,
  mods: {},
});

const handleInvoke = async (command: string, args?: InvokeArgs) => {
  invokeCalls.push({ command, args: args ?? {} });
  if (command === "get_profile_vpk_manifest") {
    const folder = args?.profileFolder ?? "default";
    return manifestsByFolder.get(folder) ?? emptyManifest();
  }
  if (command === "list_skin_set_profiles") {
    return [...manifestsByFolder.entries()].flatMap(([folder, manifest]) =>
      manifest.mods[`local-skinset-${args?.id}`]
        ? [folder === "default" ? null : folder]
        : [],
    );
  }
  if (command === "delete_skin_set") return null;
  if (command === "purge_mod") {
    const folder = args?.profileFolder ?? null;
    if (failNextPurge) {
      failNextPurge = false;
      throw new Error("Game is running");
    }
    const manifest = manifestsByFolder.get(folder ?? "default");
    if (manifest && args?.modId) delete manifest.mods[args.modId];
    onPurge?.(folder);
    return null;
  }
  if (command === "copy_local_mod_vpks" || command === "replace_mod_vpks") {
    return [];
  }
  if (command === "list_profile_folders") {
    return [];
  }
  if (command === "get_profile_vpk_snapshot") {
    const folder = args?.profileFolder ?? "default";
    return {
      manifest: manifestsByFolder.get(folder) ?? emptyManifest(),
      files: [],
    };
  }
  throw new Error(`Unexpected command ${command}`);
};

mock.module("@tauri-apps/api/core", () => ({
  ...tauriCore,
  invoke: handleInvoke,
}));

mock.module("@/lib/plugins", () => ({ getPlugins: () => [] }));
mock.module("@/lib/game-guard", () => ({
  invokeGuarded: handleInvoke,
}));

const { checkSkinSetRemoval, skinSetBuildKey, skinSetModId } =
  await import("@/lib/mods/skin-set");
const { placeholderModFromManifest } =
  await import("@/lib/store/utils/manifest-install-state");
const { usePersistedStore } = await import("@/lib/store");
const { deriveSkinSetDonorMetadata, installSkinSet, uninstallSkinSet } =
  await import("./skin-set-install");

const makeMod = ({
  remoteId,
  ...overrides
}: Partial<LocalMod> & { remoteId: string }): LocalMod => {
  const now = new Date("2026-01-01T00:00:00Z");
  return {
    id: overrides.id ?? remoteId,
    remoteId,
    name: overrides.name ?? remoteId,
    description: null,
    remoteUrl: "",
    category: "Skins",
    likes: 0,
    author: "Test",
    modAuthorId: null,
    downloadable: false,
    remoteAddedAt: now,
    remoteUpdatedAt: now,
    tags: [],
    images: [],
    hero: "Bebop",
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
    createdAt: now,
    updatedAt: now,
    status: ModStatus.Installed,
    installedVpks: [],
    ...overrides,
  };
};

const makeProfile = (
  id: ProfileId,
  folderName: string | null,
  mods: LocalMod[],
): ModProfile => ({
  id,
  name: id,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  enabledMods: {},
  isDefault: folderName === null,
  folderName,
  mods,
});

const sampleBuild = (modId = "local-skinset-abc"): SkinSetBuildResult => ({
  modId,
  outputPath: `/store/${modId}/files/skin_set_dir.vpk`,
  config: {
    id: "abc",
    name: "Bebop Set",
    model: "models/heroes_wip/bebop/bebop.vmdl_c",
    skins: [
      { kind: "stock", label: "Default" },
      {
        kind: "mod",
        label: "NSFW Donor",
        modId: "donor-nsfw",
        vpkPath: "/store/donor-nsfw/a.vpk",
      },
      {
        kind: "mod",
        label: "Safe Donor",
        modId: "donor-safe",
        vpkPath: "/store/donor-safe/b.vpk",
      },
    ],
    trigger: { kind: "lookUpCrouch", pitch: 40 },
    textureCap: "max1024",
  },
  skins: [],
  modelBones: 100,
  animationBones: 120,
  clips: 10,
  fileCount: 20,
  sizeBytes: 1024,
  textureCount: 4,
});

const PROFILE_A = createProfileId("profile-a");
const PROFILE_B = createProfileId("profile-b");

describe("skin-set-install", () => {
  beforeEach(() => {
    invokeCalls.length = 0;
    manifestsByFolder.clear();
    onPurge = null;
    failNextPurge = false;
  });

  it("protects the set during a rebuild even after its panel unmounts", async () => {
    const client = new QueryClient();
    const id = "local-skinset-abc";
    const pending = Promise.withResolvers<void>();
    const observer = new MutationObserver(client, {
      mutationKey: skinSetBuildKey(id),
      mutationFn: () => pending.promise,
    });
    const unsubscribe = observer.subscribe(() => {});
    const done = observer.mutate();
    unsubscribe();
    expect(() => checkSkinSetRemoval(client, id)).toThrow();
    expect(() =>
      checkSkinSetRemoval(client, "local-skinset-other"),
    ).not.toThrow();
    pending.resolve();
    await done;
    expect(() => checkSkinSetRemoval(client, id)).not.toThrow();
    client.clear();
  });

  it("protects every set while a new one is built and assigned an ID", async () => {
    const client = new QueryClient();
    const pending = Promise.withResolvers<void>();
    const observer = new MutationObserver(client, {
      mutationKey: skinSetBuildKey(skinSetModId("")),
      mutationFn: () => pending.promise,
    });
    const done = observer.mutate();
    expect(() => checkSkinSetRemoval(client, "local-skinset-abc")).toThrow();
    pending.resolve();
    await done;
    expect(() =>
      checkSkinSetRemoval(client, "local-skinset-abc"),
    ).not.toThrow();
    client.clear();
  });

  it("keeps recovered sets hidden until their donors have been classified", () => {
    const entry = {
      enabled: false,
      shard: 1,
      currentVpks: [],
      disabledVpks: ["skin.vpk"],
      originalVpkNames: [],
      order: null,
    };
    expect(
      placeholderModFromManifest("local-skinset-abc", entry, []).isNSFW,
    ).toBe(true);
    expect(placeholderModFromManifest("local-other", entry, []).isNSFW).toBe(
      false,
    );
  });

  it("derives NSFW classification and covers from donor mods", () => {
    const build = sampleBuild();
    const safeDonor = makeMod({
      remoteId: "donor-safe",
      images: ["https://cdn.example/safe.png"],
      isNSFW: false,
    });
    const nsfwDonor = makeMod({
      remoteId: "donor-nsfw",
      images: ["https://cdn.example/nsfw.png"],
      isNSFW: true,
    });

    const withNsfw = deriveSkinSetDonorMetadata(build, [safeDonor, nsfwDonor]);
    expect(withNsfw.isNSFW).toBe(true);
    expect(withNsfw.images).toEqual([
      "https://cdn.example/nsfw.png",
      "https://cdn.example/safe.png",
    ]);

    const missingDonor = deriveSkinSetDonorMetadata(build, [safeDonor]);
    expect(missingDonor.isNSFW).toBe(true);
    expect(missingDonor.images).toEqual(["https://cdn.example/safe.png"]);

    const allSafe = deriveSkinSetDonorMetadata(build, [
      safeDonor,
      { ...nsfwDonor, isNSFW: false },
    ]);
    expect(allSafe.isNSFW).toBe(false);
  });

  it("aborts install without touching profile files when active profile changed during build", async () => {
    usePersistedStore.setState({
      activeProfileId: PROFILE_B,
      localMods: [],
      profiles: {
        [PROFILE_A]: makeProfile(PROFILE_A, null, []),
        [PROFILE_B]: makeProfile(PROFILE_B, "profile_b", []),
      },
    });

    let enableCalled = false;
    const enableMod = async () => {
      enableCalled = true;
      return null;
    };

    const installed = await installSkinSet(
      sampleBuild(),
      enableMod,
      { profileId: PROFILE_A, profileFolder: null },
      "Bebop",
    );

    expect(installed).toBe(false);
    expect(enableCalled).toBe(false);
    expect(invokeCalls).toHaveLength(0);
  });

  it("propagates donor NSFW status onto the generated skin set mod metadata", async () => {
    const setMod = makeMod({
      remoteId: "local-skinset-abc",
      isNSFW: false,
      installedVpks: ["pak01_dir.vpk"],
    });
    const nsfwDonor = makeMod({
      remoteId: "donor-nsfw",
      images: ["https://cdn.example/nsfw.png"],
      isNSFW: true,
    });

    manifestsByFolder.set("default", {
      version: 1,
      mods: {
        "local-skinset-abc": {
          enabled: true,
          shard: 1,
          currentVpks: ["pak01_dir.vpk"],
          disabledVpks: [],
          originalVpkNames: [],
          order: 0,
        },
      },
    });

    const restoreSpy = mock(async () => []);
    usePersistedStore.setState({
      activeProfileId: PROFILE_A,
      localMods: [setMod],
      profiles: {
        [PROFILE_A]: makeProfile(PROFILE_A, null, [setMod]),
        [PROFILE_B]: makeProfile(PROFILE_B, "profile_b", [nsfwDonor, setMod]),
      },
      restoreModsFromManifest: restoreSpy,
    });

    const installed = await installSkinSet(
      sampleBuild(),
      async () => null,
      { profileId: PROFILE_A, profileFolder: null },
      "Bebop",
    );

    expect(installed).toBe(true);
    const updated = usePersistedStore
      .getState()
      .localMods.find((m) => m.remoteId === "local-skinset-abc");
    expect(updated?.isNSFW).toBe(true);
    const other = usePersistedStore
      .getState()
      .profiles[PROFILE_B].mods.find((mod) => mod.remoteId === setMod.remoteId);
    expect(other?.isNSFW).toBe(false);
    expect(other?.images).toEqual(setMod.images);
    expect(updated?.images).toEqual(["https://cdn.example/nsfw.png"]);
  });

  it("purges a deleted skin set from every profile and targets each profile's own id", async () => {
    const modA = makeMod({ remoteId: "local-skinset-abc" });
    const modB = makeMod({ remoteId: "local-skinset-abc" });
    manifestsByFolder.set("default", {
      version: 1,
      mods: {
        "local-skinset-abc": {
          enabled: true,
          shard: 1,
          currentVpks: ["pak01_dir.vpk"],
          disabledVpks: [],
          originalVpkNames: [],
          order: 0,
        },
      },
    });
    manifestsByFolder.set("profile_b", {
      version: 1,
      mods: {
        "local-skinset-abc": {
          enabled: false,
          shard: 1,
          currentVpks: [],
          disabledVpks: ["local-skinset-abc.vpk"],
          originalVpkNames: [],
          order: null,
        },
      },
    });

    const removedCalls: Array<{ remoteId: string; profileId?: ProfileId }> = [];
    const restoreSpy = mock(async () => []);

    usePersistedStore.setState({
      activeProfileId: PROFILE_A,
      localMods: [modA],
      profiles: {
        [PROFILE_A]: makeProfile(PROFILE_A, null, [modA]),
        [PROFILE_B]: makeProfile(PROFILE_B, "profile_b", [modB]),
      },
      removeMod: (remoteId: string, profileId?: ProfileId) => {
        removedCalls.push({ remoteId, profileId });
      },
      restoreModsFromManifest: restoreSpy,
    });

    // Simulate switching active profile to B while purging A.
    onPurge = (folder) => {
      if (folder === null) {
        usePersistedStore.setState({ activeProfileId: PROFILE_B });
      }
    };

    const decline = mock(async (_count: number) => false);
    expect(await uninstallSkinSet("abc", decline)).toBe(false);
    expect(decline).toHaveBeenCalledWith(2);
    expect(invokeCalls.map((call) => call.command)).toEqual([
      "list_skin_set_profiles",
    ]);
    expect(removedCalls).toHaveLength(0);
    expect(await uninstallSkinSet("abc", async () => true)).toBe(true);
    expect(invokeCalls.at(-1)).toEqual({
      command: "delete_skin_set",
      args: { id: "abc" },
    });

    const purges = invokeCalls.filter((call) => call.command === "purge_mod");
    expect(purges).toHaveLength(2);
    expect(removedCalls).toEqual([
      { remoteId: "local-skinset-abc", profileId: PROFILE_A },
      { remoteId: "local-skinset-abc", profileId: PROFILE_B },
    ]);
    expect(restoreSpy).toHaveBeenCalledTimes(1);
  });

  it("stops purging remaining profiles when the game-running guard rejects", async () => {
    manifestsByFolder.set("default", {
      version: 1,
      mods: {
        "local-skinset-abc": {
          enabled: true,
          shard: 1,
          currentVpks: ["pak01_dir.vpk"],
          disabledVpks: [],
          originalVpkNames: [],
          order: 0,
        },
      },
    });
    manifestsByFolder.set("profile_b", {
      version: 1,
      mods: {
        "local-skinset-abc": {
          enabled: true,
          shard: 1,
          currentVpks: ["pak01_dir.vpk"],
          disabledVpks: [],
          originalVpkNames: [],
          order: 0,
        },
      },
    });

    const removedCalls: string[] = [];
    usePersistedStore.setState({
      activeProfileId: PROFILE_A,
      localMods: [],
      profiles: {
        [PROFILE_A]: makeProfile(PROFILE_A, null, []),
        [PROFILE_B]: makeProfile(PROFILE_B, "profile_b", []),
      },
      removeMod: (remoteId: string) => {
        removedCalls.push(remoteId);
      },
      restoreModsFromManifest: async () => [],
    });

    const approve = mock(async (_count: number) => true);
    failNextPurge = true;
    await expect(uninstallSkinSet("abc", approve)).rejects.toThrow(
      "Game is running",
    );
    expect(
      invokeCalls.filter((call) => call.command === "purge_mod"),
    ).toHaveLength(1);
    expect(removedCalls).toHaveLength(0);
    onPurge = (folder) => {
      if (folder === null) failNextPurge = true;
    };
    await expect(uninstallSkinSet("abc", approve)).rejects.toThrow(
      "Game is running",
    );
    expect(removedCalls).toEqual(["local-skinset-abc"]);
    expect(invokeCalls.some((call) => call.command === "delete_skin_set")).toBe(
      false,
    );

    invokeCalls.length = 0;
    expect(await uninstallSkinSet("abc", approve)).toBe(true);
    expect(approve.mock.calls).toEqual([[2], [2], [1]]);
    expect(
      invokeCalls
        .filter((call) => call.command === "purge_mod")
        .map((call) => call.args.profileFolder),
    ).toEqual(["profile_b"]);
    expect(invokeCalls.at(-1)?.command).toBe("delete_skin_set");
  });

  it("asks before deleting a saved set with no installations", async () => {
    const decline = mock(async (_count: number) => false);
    expect(await uninstallSkinSet("abc", decline)).toBe(false);
    expect(decline).toHaveBeenCalledWith(0);
    expect(invokeCalls.map((call) => call.command)).toEqual([
      "list_skin_set_profiles",
    ]);
  });
});
