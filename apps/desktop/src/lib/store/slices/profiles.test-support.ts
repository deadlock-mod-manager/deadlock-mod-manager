import { mock } from "bun:test";

import type { ModDto } from "@deadlock-mods/shared";
import { ModStatus, type LocalMod } from "@/types/mods";
import { type ProfileVpkSnapshot } from "@/types/profiles";
import type { SeedManifestEntry } from "@/types/profiles";

export const profileTestLogger = {
  withMetadata() {
    return this;
  },
  withError() {
    return this;
  },
  info() {},
  debug() {},
  warn: mock(() => {}),
  error: mock(() => {}),
};
mock.module("@/lib/logger", () => ({
  createLogger: () => profileTestLogger,
  default: profileTestLogger,
}));

export const modFor = (remoteId: string): LocalMod => ({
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
  status: ModStatus.Downloaded,
});

export const snapshotFor = (
  modId = "42",
  fileShard = 1,
): ProfileVpkSnapshot => ({
  manifest: {
    version: 3,
    mods: {
      [modId]: {
        enabled: true,
        shard: 1,
        currentVpks: ["pak01_dir.vpk"],
        disabledVpks: [],
        originalVpkNames: ["original.vpk"],
        order: 0,
      },
    },
  },
  files: [
    { shard: fileShard, filename: "pak01_dir.vpk", locator: "pak01_dir.vpk" },
  ],
  missing: [],
});

/** The default snapshot after the user deleted some or all of mod 42's files. */
export const snapshotMissing = (
  missingVpks: string[],
  orphaned: boolean,
): ProfileVpkSnapshot => ({
  ...snapshotFor(),
  files: [],
  missing: [{ modId: "42", missingVpks, orphaned }],
});

type ProfileTestBackend = {
  readSnapshot: (folder: string | null) => Promise<ProfileVpkSnapshot>;
  readMetadata: (id: string) => Promise<ModDto>;
  readLocalMetadata: (
    id: string,
  ) => Promise<
    Pick<
      ModDto,
      "name" | "author" | "description" | "remoteUrl" | "category" | "isMap"
    >
  >;
  forgetOrphans: (folder: string | null, modIds: string[]) => Promise<string[]>;
  listProfileFolders: () => Promise<string[]>;
  gameinfoSearchPaths: readonly string[];
  switchProfile: (folder: string | null) => Promise<void>;
  seedManifest: (entries: SeedManifestEntry[]) => Promise<void>;
  deleteProfileFolder: (folder: string | null) => Promise<void>;
};

export const profileTestBackend: ProfileTestBackend = {
  readSnapshot: async () => snapshotFor(),
  readMetadata: async (id) => modFor(id),
  readLocalMetadata: async (id) => modFor(id),
  forgetOrphans: async (_folder, modIds) => modIds,
  listProfileFolders: async () => [],
  gameinfoSearchPaths: [],
  switchProfile: async () => {},
  seedManifest: async () => {},
  deleteProfileFolder: async () => {},
};
mock.module("@tauri-apps/api/core", () => ({
  invoke: async (
    command: string,
    args?: {
      profileFolder?: string | null;
      modIds?: string[];
      entries?: SeedManifestEntry[];
    },
  ) => {
    if (command === "get_profile_vpk_snapshot")
      return profileTestBackend.readSnapshot(args?.profileFolder ?? null);
    if (command === "forget_orphaned_mods")
      return profileTestBackend.forgetOrphans(
        args?.profileFolder ?? null,
        args?.modIds ?? [],
      );
    if (command === "list_profile_folders")
      return profileTestBackend.listProfileFolders();
    if (command === "get_shard_diagnostics")
      return {
        expectedSearchPaths: ["citadel/addons"],
        gameinfoSearchPaths: profileTestBackend.gameinfoSearchPaths,
        searchPathsInSync:
          profileTestBackend.gameinfoSearchPaths.includes("citadel/addons"),
        needsMigration: false,
      };
    if (command === "switch_profile")
      return profileTestBackend.switchProfile(args?.profileFolder ?? null);
    if (command === "delete_profile_folder")
      return profileTestBackend.deleteProfileFolder(
        args?.profileFolder ?? null,
      );
    if (command === "seed_profile_vpk_manifest_entries")
      return profileTestBackend.seedManifest(args?.entries ?? []);
    return undefined;
  },
}));
mock.module("@/lib/api-client", () => ({
  getMod: (id: string) => profileTestBackend.readMetadata(id),
}));
mock.module("@/lib/mods/local-metadata", () => ({
  readLocalModMetadata: (id: string) =>
    profileTestBackend.readLocalMetadata(id),
}));
