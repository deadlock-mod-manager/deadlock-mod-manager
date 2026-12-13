import { type ModDto } from "@deadlock-mods/shared";
import { invoke } from "@tauri-apps/api/core";
import { t } from "i18next";
import type { StateCreator } from "zustand";
import { getMod } from "@/lib/api-client";
import { getErrorMessage } from "@/lib/errors";
import { createLogger } from "@/lib/logger";
import type { ImportedModDownloads } from "@/lib/profiles/types";
import { isInstalledModWithVpks } from "@/lib/mods/installed-helpers";
import { readLocalModMetadata } from "@/lib/mods/local-metadata";
import { unresolvedNativeProvenance } from "@/lib/mods/native-provenance";
import { type LocalMod, ModStatus, type InstalledModInfo } from "@/types/mods";
import { isTauriError } from "@/types/tauri";
import {
  createProfileId,
  DEFAULT_PROFILE_ID,
  DEFAULT_PROFILE_NAME,
  type ModProfile,
  type ModProfileEntry,
  type ProfileId,
  type ProfileSwitchResult,
  type ProfileVpkFile,
  type ProfileVpkSnapshot,
  type SeedManifestEntry,
  type VpkManifest,
  type VpkManifestEntry,
} from "@/types/profiles";
import {
  ENABLED_VPK_PATTERN,
  canForgetMod,
  enabledVpkLocators,
  installedVpksFromManifest,
  needsInstallStateRepair,
  placeholderModFromManifest,
} from "../utils/manifest-install-state";
import { isPlainObject } from "../merge";
import { applyToModsInProfile } from "../utils/mod-slice";
import { invokeGuarded } from "@/lib/game-guard";
import type { NextMatchSkinsState } from "./next-match-skins";

const logger = createLogger("profiles");

type DeleteProfileResult = "deleted" | "installing" | "failed";
type ProfileSyncResult = "synced" | "skipped" | "failed";

export interface ProfilesState {
  profiles: Record<ProfileId, ModProfile>;
  activeProfileId: ProfileId;
  isSwitching: boolean;
  isSyncingProfiles: boolean;
  pendingDefaultProfileSwitch: boolean;
  profileReinstall: "review" | "active" | null;
  openProfileReinstall: () => void;
  startProfileReinstall: (profileId: ProfileId) => boolean;
  closeProfileReinstall: () => void;
  profileSyncRevisions: Record<ProfileId, number>;

  createProfile: (
    name: string,
    description?: string,
  ) => Promise<ProfileId | null>;
  deleteProfile: (profileId: ProfileId) => Promise<DeleteProfileResult>;
  updateProfile: (
    profileId: ProfileId,
    updates: Partial<Pick<ModProfile, "name" | "description">>,
  ) => boolean;
  setProfileFolderName: (profileId: ProfileId, folderName: string) => void;
  upsertProfile: (profile: ModProfile) => void;
  createImportProfileFolder: (
    profileId: ProfileId,
    profileName: string,
  ) => Promise<string>;
  applyImportInstalledModsToProfile: (
    profileId: ProfileId,
    installedMods: InstalledModInfo[],
    modsDataByRemoteId: Map<string, ModDto>,
    downloadsByRemoteId: Map<string, ImportedModDownloads>,
  ) => void;

  switchToProfile: (profileId: ProfileId) => Promise<ProfileSwitchResult>;
  setModEnabledInProfile: (
    profileId: ProfileId,
    remoteId: string,
    enabled: boolean,
  ) => void;
  setModEnabledInCurrentProfile: (remoteId: string, enabled: boolean) => void;
  isModEnabledInProfile: (profileId: ProfileId, remoteId: string) => boolean;
  isModEnabledInCurrentProfile: (remoteId: string) => boolean;

  getActiveProfile: () => ModProfile | undefined;
  getProfile: (profileId: ProfileId) => ModProfile | undefined;
  getAllProfiles: () => ModProfile[];
  getProfilesCount: () => number;
  getEnabledModsCount: () => number;
  syncProfilesWithFilesystem: () => Promise<ProfileSyncResult>;
  bumpProfileSyncRevision: (profileId: ProfileId) => number;
  syncProfileEnabledMods: (profileId: ProfileId) => Promise<void>;
  /**
   * Reconcile every profile with its manifest and the files on disk. Resolves
   * to the names of mods removed because the user deleted all their VPKs.
   */
  restoreModsFromManifest: () => Promise<string[]>;
  saveCurrentModsToProfile: () => void;
  loadModsFromProfile: (profileId: ProfileId) => void;
}

const createDefaultProfile = (): ModProfile => ({
  id: DEFAULT_PROFILE_ID,
  name: DEFAULT_PROFILE_NAME,
  description: "The default mod profile",
  createdAt: new Date(),
  lastUsed: new Date(),
  enabledMods: {},
  isDefault: true,
  folderName: null,
  mods: [],
});

export const profilesDeepMergeKeys =
  [] as const satisfies readonly (keyof ProfilesState)[];

const RECOVERED_PROFILE_DESCRIPTION = "Profile detected from filesystem";
const PROFILE_FOLDER_NAME_PATTERN = /^(profile_\d+_[^_]+)(?:_(.+))?$/;

const toRecoveredProfileName = (value: string) => {
  const displayName = value
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

  return (
    displayName ||
    t("profiles.unknownProfile", { defaultValue: "Unknown Profile" })
  );
};

const getRecoveredProfileDetails = (folderName: string) => {
  const match = folderName.match(PROFILE_FOLDER_NAME_PATTERN);

  return {
    profileId: createProfileId(match?.[1] ?? folderName),
    displayName: toRecoveredProfileName(match?.[2] ?? folderName),
  };
};

const shouldReplaceRecoveredProfileName = (profile: ModProfile) =>
  profile.description === RECOVERED_PROFILE_DESCRIPTION || !profile.name.trim();

const pickRecoveredProfileSource = (
  existingProfile: ModProfile | undefined,
  recoveredProfile: ModProfile,
) => {
  if (!existingProfile) {
    return recoveredProfile;
  }

  if (existingProfile.mods.length !== recoveredProfile.mods.length) {
    return existingProfile.mods.length > recoveredProfile.mods.length
      ? existingProfile
      : recoveredProfile;
  }

  return Object.keys(existingProfile.enabledMods).length >=
    Object.keys(recoveredProfile.enabledMods).length
    ? existingProfile
    : recoveredProfile;
};

const normalizeRecoveredProfileIds = (
  profiles: Record<ProfileId, ModProfile>,
  activeProfileId: ProfileId,
) => {
  const nextProfiles = { ...profiles };
  let nextActiveProfileId = activeProfileId;
  let changed = false;

  for (const profile of Object.values(profiles)) {
    if (profile.isDefault || !profile.folderName) {
      continue;
    }

    const { profileId, displayName } = getRecoveredProfileDetails(
      profile.folderName,
    );

    if (profile.id === profileId) {
      continue;
    }

    const sourceProfile = pickRecoveredProfileSource(
      nextProfiles[profileId],
      profile,
    );

    delete nextProfiles[profile.id];
    nextProfiles[profileId] = {
      ...sourceProfile,
      id: profileId,
      folderName: profile.folderName,
      name: shouldReplaceRecoveredProfileName(sourceProfile)
        ? displayName
        : sourceProfile.name,
    };

    if (nextActiveProfileId === profile.id) {
      nextActiveProfileId = profileId;
    }

    changed = true;
  }

  return {
    profiles: changed ? nextProfiles : profiles,
    activeProfileId: nextActiveProfileId,
    changed,
  };
};

type ProfilesSliceStore = ProfilesState &
  Pick<NextMatchSkinsState, "ownSkinPicks"> & { localMods: LocalMod[] };

// Pending Wardrobe picks belong to the game session that mounted the old profile.
const activateProfile = (activeProfileId: ProfileId, mods: LocalMod[]) => ({
  activeProfileId,
  pendingDefaultProfileSwitch: false,
  profileReinstall: null,
  localMods: [...mods],
  ownSkinPicks: [],
});

// A server join mounts its own paths ahead of the active profile's.
const profileAlreadyMounted = async (profileFolder: string | null) => {
  const { searchPathsInSync, needsMigration } = await invoke<{
    searchPathsInSync: boolean;
    needsMigration: boolean;
  }>("get_shard_diagnostics", { profileFolder });
  return searchPathsInSync && !needsMigration;
};

type ActiveProfileState = Pick<
  ProfilesSliceStore,
  "profiles" | "activeProfileId" | "localMods"
>;

/**
 * An active profile id with no profile behind it turns every profile-scoped
 * write into a no-op, so downloads never leave "downloading". The default
 * profile takes over, holding the library the user was looking at rather than
 * its own, possibly stale, snapshot.
 */
export const repairMissingActiveProfile = <T extends ActiveProfileState>(
  state: T,
): T => {
  // A corrupt persisted value would otherwise be spread character by character.
  const profiles: Record<ProfileId, ModProfile> = isPlainObject(state.profiles)
    ? state.profiles
    : {};
  if (profiles[state.activeProfileId]) {
    return state;
  }

  logger
    .withMetadata({
      missingProfileId: state.activeProfileId,
      modsCount: state.localMods.length,
    })
    .warn("Active profile is missing; falling back to the default profile");

  const defaultProfile = profiles[DEFAULT_PROFILE_ID] ?? createDefaultProfile();

  return {
    ...state,
    activeProfileId: DEFAULT_PROFILE_ID,
    ownSkinPicks: [],
    profiles: {
      ...profiles,
      [DEFAULT_PROFILE_ID]: { ...defaultProfile, mods: [...state.localMods] },
    },
  };
};

type ManifestRepair = {
  remoteId: string;
  status: ModStatus;
  installedVpks: string[];
  missingVpks: string[];
  installOrder?: number;
};

const matchesInstalledVpk = (installedVpk: string, vpk: ProfileVpkFile) => {
  const normalized = installedVpk.replaceAll("\\", "/");
  return normalized.includes("/")
    ? normalized === vpk.locator
    : normalized === vpk.filename;
};

type ManifestReconciliation = {
  repaired: ManifestRepair[];
  restored: LocalMod[];
  /** Mods whose every VPK was deleted; already dropped from the manifest. */
  forgotten: string[];
  /** Store-only removals without a manifest; require a fresh revision. */
  forgottenFromSnapshot?: string[];
};

/**
 * Works out what a profile's library owes its manifest without entering the
 * store: the snapshot read and any catalog lookup happen here, so the state is
 * touched once, under the caller's revision guard.
 *
 * Adding back a mod the store never had needs catalog metadata, so it stays
 * opt-in for the profile the user is actually in. Repairing a tracked mod's
 * install state needs nothing but the manifest and runs for every profile.
 *
 * A mod whose every VPK the user deleted is dropped from the manifest here,
 * so it cannot be restored later; one that lost only some files, or that the
 * mods store can restore, is kept and flagged with what it lost.
 */
const planManifestReconciliation = async (
  profileId: ProfileId,
  profile: ModProfile,
  restoreMissing: boolean,
): Promise<ManifestReconciliation | null> => {
  let snapshot: ProfileVpkSnapshot;
  try {
    snapshot = await invoke<ProfileVpkSnapshot>("get_profile_vpk_snapshot", {
      profileFolder: profile.folderName,
    });
  } catch (error) {
    logger
      .withMetadata({ profileId, folderName: profile.folderName })
      .withError(error)
      .warn("Failed to load snapshot for restoration");
    return null;
  }

  const manifestEntries = Object.entries(snapshot.manifest.mods);
  if (manifestEntries.length === 0) {
    // Legacy profiles can have VPKs without a manifest. Keep a mod while any
    // of its files remain, or while files exist but its locators are unknown.
    const forgottenFromSnapshot = profile.mods
      .filter((mod) => {
        const installedVpks = mod.installedVpks;
        const claimsInstallation =
          mod.status === ModStatus.Installed ||
          (installedVpks?.length ?? 0) > 0 ||
          profile.enabledMods[mod.remoteId]?.enabled === true;
        if (!canForgetMod(mod) || !claimsInstallation) return false;
        if (snapshot.files.length === 0) return true;
        if (!installedVpks?.length) return false;
        return !snapshot.files.some(
          (vpk) =>
            (vpk.shard === 1 && vpk.filename.startsWith(`${mod.remoteId}_`)) ||
            installedVpks.some((installedVpk) =>
              matchesInstalledVpk(installedVpk, vpk),
            ),
        );
      })
      .map((mod) => mod.remoteId);
    return forgottenFromSnapshot.length > 0
      ? { repaired: [], restored: [], forgotten: [], forgottenFromSnapshot }
      : null;
  }

  const trackedById = new Map<string, LocalMod>(
    profile.mods.map((mod) => [mod.remoteId, mod]),
  );
  const locators = enabledVpkLocators(snapshot.files);
  const missingById = new Map(
    snapshot.missing.map((missing) => [missing.modId, missing]),
  );
  const orphanIds = manifestEntries
    .map(([modId]) => modId)
    .filter((modId) => {
      const tracked = trackedById.get(modId);
      return (
        missingById.get(modId)?.orphaned === true &&
        (!tracked || canForgetMod(tracked))
      );
    });
  const orphans = new Set(orphanIds);

  const missingEntries: [string, VpkManifestEntry][] = [];
  const repaired: ManifestRepair[] = [];
  for (const [modId, entry] of manifestEntries) {
    if (orphans.has(modId)) {
      continue;
    }
    const tracked = trackedById.get(modId);
    if (!tracked || tracked.metadataPending) {
      if (restoreMissing) {
        missingEntries.push([modId, entry]);
      }
      continue;
    }
    const installedVpks = installedVpksFromManifest(entry, locators);
    const missingVpks = missingById.get(modId)?.missingVpks ?? [];
    if (!needsInstallStateRepair(tracked, installedVpks, missingVpks)) {
      continue;
    }
    repaired.push({
      remoteId: modId,
      status:
        installedVpks.length > 0 ? ModStatus.Installed : ModStatus.Downloaded,
      installedVpks,
      missingVpks,
      // An absent manifest order must not replace the saved library order.
      ...(entry.order === null || entry.order === undefined
        ? {}
        : { installOrder: entry.order }),
    });
  }
  if (
    missingEntries.length === 0 &&
    repaired.length === 0 &&
    orphanIds.length === 0
  ) {
    return null;
  }

  let forgotten: string[] = [];
  if (orphanIds.length > 0) {
    try {
      forgotten = await invoke<string[]>("forget_orphaned_mods", {
        profileFolder: profile.folderName,
        modIds: orphanIds,
      });
    } catch (error) {
      logger
        .withMetadata({ profileId, orphanIds })
        .withError(error)
        .warn("Failed to forget mods whose VPKs were deleted");
    }
  }

  const restored: LocalMod[] = [];
  for (const [modId, entry] of missingEntries) {
    const installedVpks = installedVpksFromManifest(entry, locators);
    const missingVpks = missingById.get(modId)?.missingVpks ?? [];
    let restoredMod: LocalMod;
    try {
      const remoteDetails = modId.startsWith("local-")
        ? undefined
        : await getMod(modId);
      const modDetails = remoteDetails ?? (await readLocalModMetadata(modId));
      const rememberedSource = trackedById.get(modId)?.source;
      const source =
        rememberedSource ??
        (remoteDetails?.source
          ? unresolvedNativeProvenance(remoteDetails.source)
          : undefined);
      restoredMod = {
        ...placeholderModFromManifest(modId, entry, installedVpks),
        ...trackedById.get(modId),
        ...modDetails,
        metadataPending: false,
        status:
          installedVpks.length > 0 ? ModStatus.Installed : ModStatus.Downloaded,
        installedVpks,
        missingVpks,
        installOrder: entry.order ?? profile.mods.length + restored.length,
        downloadedAt: new Date(),
      };
      if (source) restoredMod.source = source;
    } catch (error) {
      const log = logger.withMetadata({ profileId, modId }).withError(error);
      if (trackedById.get(modId)?.metadataPending) {
        log.debug("Mod metadata still unavailable");
      } else {
        log.warn("Using placeholder for unavailable mod metadata");
      }
      restoredMod = {
        ...placeholderModFromManifest(modId, entry, installedVpks),
        missingVpks,
      };
    }

    restored.push(restoredMod);
  }

  return { repaired, restored, forgotten };
};

type SliceSet = Parameters<
  StateCreator<ProfilesSliceStore, [], [], ProfilesState>
>[0];
type SliceGet = Parameters<
  StateCreator<ProfilesSliceStore, [], [], ProfilesState>
>[1];

/**
 * Reconcile every profile with its manifest and the files on disk. Resolves to
 * the names of mods removed because the user deleted all their VPKs.
 */
const reconcileAllProfiles = async (
  set: SliceSet,
  get: SliceGet,
): Promise<string[]> => {
  const { activeProfileId, profiles } = get();
  const otherProfileIds = (Object.keys(profiles) as ProfileId[]).filter(
    (profileId) => profileId !== activeProfileId,
  );

  const removedNames: string[] = [];
  for (const profileId of [activeProfileId, ...otherProfileIds]) {
    const profile = profiles[profileId];
    if (!profile) {
      continue;
    }

    const revision = get().bumpProfileSyncRevision(profileId);
    const plan = await planManifestReconciliation(
      profileId,
      profile,
      profileId === activeProfileId,
    );
    if (!plan) {
      continue;
    }

    const placeholderCount = plan.restored.filter(
      (mod) => mod.metadataPending,
    ).length;
    const restoredCount = plan.restored.length - placeholderCount;
    const forgottenCount =
      plan.forgotten.length + (plan.forgottenFromSnapshot?.length ?? 0);
    if (restoredCount || plan.repaired.length || forgottenCount) {
      logger
        .withMetadata({
          profileId,
          revision,
          restoredCount,
          placeholderCount,
          repairedCount: plan.repaired.length,
          forgottenCount,
        })
        .info("Prepared profile changes from manifest");
    }

    set((state) => {
      const current = state.profiles[profileId];
      if (!current || current.folderName !== profile.folderName) {
        return state;
      }
      // The manifest already forgot these mods, so they leave the library
      // even when a newer sync superseded the rest of this plan; otherwise
      // nothing would ever remove them.
      const fresh = state.profileSyncRevisions[profileId] === revision;
      const forgotten = new Set(
        [
          ...plan.forgotten,
          ...(fresh ? (plan.forgottenFromSnapshot ?? []) : []),
        ].filter((remoteId) => {
          const mod = current.mods.find((item) => item.remoteId === remoteId);
          return !mod || canForgetMod(mod);
        }),
      );
      if (!fresh && forgotten.size === 0) {
        return state;
      }
      const enabledMods = { ...current.enabledMods };
      for (const remoteId of forgotten) {
        delete enabledMods[remoteId];
      }
      const next = applyToModsInProfile(state, profileId, (mods) => {
        const reconciled = mods.filter((mod) => {
          if (!forgotten.has(mod.remoteId)) return true;
          removedNames.push(mod.name);
          return false;
        });
        if (!fresh) return reconciled;
        for (const repaired of plan.repaired) {
          const index = reconciled.findIndex(
            (mod) => mod.remoteId === repaired.remoteId,
          );
          if (index < 0) continue;
          reconciled[index] = { ...reconciled[index], ...repaired };
          if (repaired.status === ModStatus.Installed) {
            enabledMods[repaired.remoteId] = {
              remoteId: repaired.remoteId,
              enabled: true,
              lastModified: new Date(),
            };
          } else delete enabledMods[repaired.remoteId];
        }
        for (const restored of plan.restored) {
          const index = reconciled.findIndex(
            (mod) => mod.remoteId === restored.remoteId,
          );
          if (index >= 0 && !reconciled[index].metadataPending) continue;
          if (index >= 0)
            reconciled[index] = { ...reconciled[index], ...restored };
          else reconciled.push(restored);
          if (restored.status === ModStatus.Installed) {
            enabledMods[restored.remoteId] = {
              remoteId: restored.remoteId,
              enabled: true,
              lastModified: new Date(),
            };
          } else delete enabledMods[restored.remoteId];
        }
        return reconciled;
      });
      const nextProfile = next.profiles[profileId];
      if (!nextProfile) {
        return next;
      }
      return {
        ...next,
        profiles: {
          ...next.profiles,
          [profileId]: {
            ...nextProfile,
            enabledMods,
          },
        },
      };
    });
  }
  return removedNames;
};

// Reconciliations run one at a time: a watcher burst during startup must not
// read a manifest another run is about to change.
let reconciliationQueue: Promise<unknown> = Promise.resolve();

export const createProfilesSlice: StateCreator<
  ProfilesSliceStore,
  [],
  [],
  ProfilesState
> = (set, get, _store): ProfilesState => ({
  profiles: {
    [DEFAULT_PROFILE_ID]: createDefaultProfile(),
  },
  activeProfileId: DEFAULT_PROFILE_ID,
  isSwitching: false,
  isSyncingProfiles: false,
  pendingDefaultProfileSwitch: false,
  profileReinstall: null,
  profileSyncRevisions: {},

  openProfileReinstall: () => {
    const state = get();
    if (state.isSwitching || state.isSyncingProfiles || state.profileReinstall)
      return;
    set({ profileReinstall: "review" });
  },

  startProfileReinstall: (profileId) => {
    const state = get();
    if (
      state.profileReinstall !== "review" ||
      state.activeProfileId !== profileId ||
      state.isSwitching ||
      state.isSyncingProfiles
    )
      return false;
    // File selection and recovery outlive the mutation that prepared them.
    set({ profileReinstall: "active" });
    return true;
  },

  closeProfileReinstall: () => set({ profileReinstall: null }),

  bumpProfileSyncRevision: (profileId) => {
    const revisions = get().profileSyncRevisions;
    const next = (revisions[profileId] ?? 0) + 1;
    set({ profileSyncRevisions: { ...revisions, [profileId]: next } });
    return next;
  },

  createProfile: async (name: string, description?: string) => {
    const profileId = createProfileId(
      `profile_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
    );

    let folderName: string | null = null;

    try {
      folderName = await invokeGuarded<string>("create_profile_folder", {
        profileId,
        profileName: name.trim(),
      });
      logger
        .withMetadata({ profileId, folderName })
        .info("Created profile folder");
      const newProfile: ModProfile = {
        id: profileId,
        name: name.trim(),
        description: description?.trim(),
        createdAt: new Date(),
        enabledMods: {},
        isDefault: false,
        folderName: folderName,
        mods: [],
      };

      set((state) => ({
        profiles: {
          ...state.profiles,
          [profileId]: newProfile,
        },
      }));

      return profileId;
    } catch (error) {
      logger
        .withMetadata({ profileId })
        .withError(error)
        .error("Failed to create profile folder");
      return null;
    }
  },

  deleteProfile: async (profileId: ProfileId) => {
    const { profiles, activeProfileId } = get();
    const profile = profiles[profileId];

    if (!profile || profile.isDefault) {
      return "failed";
    }

    const isDeletingActiveProfile = activeProfileId === profileId;
    if (isDeletingActiveProfile && get().profileReinstall === "active")
      return "installing";
    const fallbackProfile =
      profiles[DEFAULT_PROFILE_ID] ?? createDefaultProfile();
    let switchedToFallback = false;

    try {
      if (isDeletingActiveProfile) {
        set({ isSwitching: true });

        await invokeGuarded("switch_profile", {
          profileFolder: fallbackProfile.folderName,
        });
        switchedToFallback = true;
        logger
          .withMetadata({
            deletedProfileId: profileId,
            fallbackProfileId: DEFAULT_PROFILE_ID,
            fallbackFolderName: fallbackProfile.folderName,
          })
          .info("Switched to fallback profile before deletion");
      }

      if (profile.folderName) {
        await invokeGuarded("delete_profile_folder", {
          profileFolder: profile.folderName,
        });
        logger
          .withMetadata({
            profileId,
            folderName: profile.folderName,
          })
          .info("Deleted profile folder");
      }

      const deletedAt = new Date();

      set((state) => {
        const remainingProfiles = { ...state.profiles };

        if (!remainingProfiles[DEFAULT_PROFILE_ID]) {
          remainingProfiles[DEFAULT_PROFILE_ID] = fallbackProfile;
        }

        delete remainingProfiles[profileId];

        if (!isDeletingActiveProfile) {
          return {
            profiles: remainingProfiles,
          };
        }

        const nextActiveProfile = remainingProfiles[DEFAULT_PROFILE_ID];

        return {
          profiles: {
            ...remainingProfiles,
            [DEFAULT_PROFILE_ID]: {
              ...nextActiveProfile,
              lastUsed: deletedAt,
            },
          },
          ...activateProfile(DEFAULT_PROFILE_ID, nextActiveProfile.mods),
        };
      });

      return "deleted";
    } catch (error) {
      if (switchedToFallback) {
        set((state) => {
          const rolledBackTo =
            state.profiles[DEFAULT_PROFILE_ID] ?? fallbackProfile;
          return {
            profiles: { ...state.profiles, [DEFAULT_PROFILE_ID]: rolledBackTo },
            ...activateProfile(DEFAULT_PROFILE_ID, rolledBackTo.mods),
          };
        });
      }
      const log = logger
        .withMetadata({
          profileId,
          folderName: profile.folderName,
          isDeletingActiveProfile,
          switchedToFallback,
        })
        .withError(error);
      if (isTauriError(error) && error.kind === "downloadInstalling") {
        log.warn("Profile delete refused while one of its mods installs");
        return "installing";
      }
      log.error("Failed to delete profile");
      return "failed";
    } finally {
      if (isDeletingActiveProfile) {
        set({ isSwitching: false });
      }
    }
  },

  updateProfile: (
    profileId: ProfileId,
    updates: Partial<Pick<ModProfile, "name" | "description">>,
  ) => {
    const { profiles } = get();
    const profile = profiles[profileId];

    if (!profile) {
      return false;
    }

    const updatedProfile: ModProfile = {
      ...profile,
      ...updates,
      name: updates.name?.trim() || profile.name,
      description: updates.description?.trim(),
    };

    set((state) => ({
      profiles: {
        ...state.profiles,
        [profileId]: updatedProfile,
      },
    }));

    return true;
  },

  setProfileFolderName: (profileId: ProfileId, folderName: string) => {
    set((state) => {
      const profile = state.profiles[profileId];

      if (!profile) {
        return state;
      }

      return {
        profiles: {
          ...state.profiles,
          [profileId]: {
            ...profile,
            folderName,
          },
        },
      };
    });
  },

  upsertProfile: (profile: ModProfile) => {
    set((state) => ({
      profiles: {
        ...state.profiles,
        [profile.id]: profile,
      },
    }));
  },

  createImportProfileFolder: async (
    profileId: ProfileId,
    profileName: string,
  ): Promise<string> => {
    const folderName = await invokeGuarded<string>("create_profile_folder", {
      profileId,
      profileName,
    });

    get().setProfileFolderName(profileId, folderName);
    return folderName;
  },

  applyImportInstalledModsToProfile: (
    profileId: ProfileId,
    installedMods: InstalledModInfo[],
    modsDataByRemoteId: Map<string, ModDto>,
    downloadsByRemoteId: Map<string, ImportedModDownloads>,
  ) => {
    // A sync that read the profile before the import would write the old
    // mods and picks back over it. An import that installed nothing leaves
    // that sync's result valid.
    if (installedMods.length > 0) get().bumpProfileSyncRevision(profileId);
    set((state) => {
      const profile = state.profiles[profileId];

      if (!profile) {
        return state;
      }

      const now = new Date();
      const updateActiveLocalMods = state.activeProfileId === profileId;
      const nextProfileMods = [...profile.mods];
      const profileIndexesByRemoteId = new Map(
        nextProfileMods.map((mod, index) => [mod.remoteId, index]),
      );
      const nextEnabledMods = { ...profile.enabledMods };
      const nextLocalMods = updateActiveLocalMods
        ? [...state.localMods]
        : state.localMods;
      const localIndexesByRemoteId = updateActiveLocalMods
        ? new Map(nextLocalMods.map((mod, index) => [mod.remoteId, index]))
        : null;

      for (const installedMod of installedMods) {
        const modData = modsDataByRemoteId.get(installedMod.modId);

        if (!modData) {
          continue;
        }

        const existingProfileIndex = profileIndexesByRemoteId.get(
          installedMod.modId,
        );
        const existingProfileMod =
          existingProfileIndex === undefined
            ? undefined
            : nextProfileMods[existingProfileIndex];
        const existingLocalIndex = localIndexesByRemoteId?.get(
          installedMod.modId,
        );
        const existingLocalMod =
          existingLocalIndex === undefined
            ? undefined
            : nextLocalMods[existingLocalIndex];
        const baseMod = existingProfileMod ?? existingLocalMod;

        const nextMod: LocalMod = {
          ...(baseMod ?? modData),
          // The files on disk now come from this import, so its picks replace
          // any earlier ones; sharing the profile passes them on.
          ...downloadsByRemoteId.get(installedMod.modId),
          downloadedAt: baseMod?.downloadedAt ?? now,
          status: ModStatus.Installed,
          installedVpks: installedMod.installedVpks,
          installedFileTree: installedMod.fileTree,
        };

        if (existingProfileIndex === undefined) {
          profileIndexesByRemoteId.set(
            installedMod.modId,
            nextProfileMods.length,
          );
          nextProfileMods.push(nextMod);
        } else {
          nextProfileMods[existingProfileIndex] = nextMod;
        }

        nextEnabledMods[installedMod.modId] = {
          remoteId: installedMod.modId,
          enabled: true,
          lastModified: now,
        };

        if (updateActiveLocalMods && localIndexesByRemoteId) {
          if (existingLocalIndex === undefined) {
            localIndexesByRemoteId.set(
              installedMod.modId,
              nextLocalMods.length,
            );
            nextLocalMods.push(nextMod);
          } else {
            nextLocalMods[existingLocalIndex] = nextMod;
          }
        }
      }

      const nextPartial: Partial<ProfilesSliceStore> = {
        profiles: {
          ...state.profiles,
          [profileId]: {
            ...profile,
            enabledMods: nextEnabledMods,
            mods: nextProfileMods,
          },
        },
      };

      if (updateActiveLocalMods) {
        nextPartial.localMods = nextLocalMods;
      }

      return nextPartial;
    });
  },

  switchToProfile: async (profileId: ProfileId) => {
    logger.withMetadata({ profileId }).info("Switching to profile");
    const state = get();
    const { profiles, activeProfileId } = state;
    const targetProfile = profiles[profileId];
    const retryingDefault =
      state.pendingDefaultProfileSwitch && profileId === DEFAULT_PROFILE_ID;

    if (!targetProfile || (profileId === activeProfileId && !retryingDefault)) {
      logger
        .withMetadata({ profileId })
        .error("Profile not found or already active");
      return {
        disabledMods: [],
        enabledMods: [],
        errors: targetProfile ? [] : [`Profile ${profileId} not found`],
      };
    }

    if (state.isSwitching || state.profileReinstall === "active") {
      return {
        disabledMods: [],
        enabledMods: [],
        errors: [
          state.isSwitching
            ? t("profiles.switching")
            : t("profiles.deleteInstalling"),
        ],
      };
    }

    set({ isSwitching: true });

    const result: ProfileSwitchResult = {
      disabledMods: [],
      enabledMods: [],
      errors: [],
    };

    try {
      if (!retryingDefault) get().saveCurrentModsToProfile();

      const profileFolder = targetProfile.folderName;
      if (!retryingDefault || !(await profileAlreadyMounted(profileFolder))) {
        await invokeGuarded("switch_profile", { profileFolder });
      }
      if (retryingDefault) {
        set({ pendingDefaultProfileSwitch: false });
        return result;
      }
      logger
        .withMetadata({
          profileId,
          folderName: targetProfile.folderName,
        })
        .info("Successfully switched profile gameinfo.gi path");

      const now = new Date();
      set((state) => {
        // A download or install for the profile may have landed during the
        // backend switch, so activate what the store holds now.
        const target = state.profiles[profileId] ?? targetProfile;
        return {
          ...activateProfile(profileId, target.mods),
          profiles: {
            ...state.profiles,
            [profileId]: { ...target, lastUsed: now },
          },
        };
      });

      await get().syncProfileEnabledMods(profileId);
    } catch (error) {
      logger
        .withMetadata({ profileId })
        .withError(error)
        .error("Failed to switch profile");
      result.errors.push(`Failed to switch profile: ${getErrorMessage(error)}`);
    } finally {
      set({ isSwitching: false });
    }

    return result;
  },

  setModEnabledInProfile: (
    profileId: ProfileId,
    remoteId: string,
    enabled: boolean,
  ) => {
    const { profiles } = get();
    const profile = profiles[profileId];

    if (!profile) {
      return;
    }

    const profileEntry: ModProfileEntry = {
      remoteId,
      enabled,
      lastModified: new Date(),
    };

    get().bumpProfileSyncRevision(profileId);

    set((state) => ({
      profiles: {
        ...state.profiles,
        [profileId]: {
          ...profile,
          enabledMods: {
            ...profile.enabledMods,
            [remoteId]: profileEntry,
          },
        },
      },
    }));
  },

  setModEnabledInCurrentProfile: (remoteId: string, enabled: boolean) => {
    const { activeProfileId, setModEnabledInProfile } = get();
    setModEnabledInProfile(activeProfileId, remoteId, enabled);
  },

  isModEnabledInProfile: (profileId: ProfileId, remoteId: string) => {
    const { profiles } = get();
    const profile = profiles[profileId];
    return profile?.enabledMods[remoteId]?.enabled ?? false;
  },

  isModEnabledInCurrentProfile: (remoteId: string) => {
    const { activeProfileId, isModEnabledInProfile } = get();
    return isModEnabledInProfile(activeProfileId, remoteId);
  },

  getActiveProfile: () => {
    const { profiles, activeProfileId } = get();
    return profiles[activeProfileId];
  },

  getProfile: (profileId: ProfileId) => {
    const { profiles } = get();
    return profiles[profileId];
  },

  getAllProfiles: () => {
    const { profiles } = get();
    return Object.values(profiles).sort((a, b) => {
      // Default profile first, then by last used, then by creation date
      if (a.isDefault) return -1;
      if (b.isDefault) return 1;

      // Handle lastUsed being a Date or string (from deserialization)
      const aLastUsed = a.lastUsed
        ? typeof a.lastUsed === "string"
          ? new Date(a.lastUsed).getTime()
          : a.lastUsed.getTime()
        : 0;
      const bLastUsed = b.lastUsed
        ? typeof b.lastUsed === "string"
          ? new Date(b.lastUsed).getTime()
          : b.lastUsed.getTime()
        : 0;

      if (aLastUsed !== bLastUsed) {
        return bLastUsed - aLastUsed; // Most recently used first
      }

      // Handle createdAt being a Date or string (from deserialization)
      const aCreated =
        typeof a.createdAt === "string"
          ? new Date(a.createdAt).getTime()
          : a.createdAt.getTime();
      const bCreated =
        typeof b.createdAt === "string"
          ? new Date(b.createdAt).getTime()
          : b.createdAt.getTime();

      return bCreated - aCreated; // Most recently created first
    });
  },

  getProfilesCount: () => {
    const { profiles } = get();
    return Object.keys(profiles).length;
  },

  getEnabledModsCount: () => {
    const { localMods } = get();
    return localMods.filter(isInstalledModWithVpks).length;
  },

  saveCurrentModsToProfile: () => {
    const { activeProfileId, profiles, localMods } = get();
    const profile = profiles[activeProfileId];

    if (!profile) {
      logger
        .withMetadata({ activeProfileId })
        .error("Cannot save mods: active profile not found");
      return;
    }

    logger
      .withMetadata({
        profileId: activeProfileId,
        modsCount: localMods.length,
      })
      .info("Saving current mods to profile");

    set((state) => ({
      profiles: {
        ...state.profiles,
        [activeProfileId]: {
          ...profile,
          mods: [...localMods],
        },
      },
    }));
  },

  loadModsFromProfile: (profileId: ProfileId) => {
    const { profiles } = get();
    const profile = profiles[profileId];

    if (!profile) {
      logger
        .withMetadata({ profileId })
        .error("Cannot load mods: profile not found");
      return;
    }

    logger
      .withMetadata({
        profileId,
        modsCount: profile.mods.length,
      })
      .info("Loading mods from profile");

    set({ localMods: [...profile.mods] });
  },

  syncProfileEnabledMods: async (profileId: ProfileId) => {
    const revision = get().bumpProfileSyncRevision(profileId);
    try {
      const { profiles } = get();
      const profile = profiles[profileId];

      if (!profile) {
        logger.withMetadata({ profileId }).error("Profile not found for sync");
        return;
      }

      const localMods = profile.mods;

      let allVpks: ProfileVpkFile[] = [];
      let manifest: VpkManifest = { version: 0, mods: {} };
      try {
        const snapshot = await invoke<ProfileVpkSnapshot>(
          "get_profile_vpk_snapshot",
          {
            profileFolder: profile.folderName,
          },
        );
        allVpks = snapshot.files;
        manifest = snapshot.manifest;
      } catch (error) {
        logger
          .withMetadata({ profileId, folderName: profile.folderName })
          .withError(error)
          .warn(
            "Failed to load VPK snapshot; falling back to filename-pattern detection",
          );
        try {
          allVpks = await invoke<ProfileVpkFile[]>(
            "get_profile_installed_vpks",
            {
              profileFolder: profile.folderName,
            },
          );
        } catch (fallbackError) {
          logger
            .withMetadata({ profileId, folderName: profile.folderName })
            .withError(fallbackError)
            .warn("Failed to list profile VPKs during snapshot fallback");
          allVpks = [];
        }
      }

      const locators = enabledVpkLocators(allVpks);
      const updatedEnabledMods: Record<string, ModProfileEntry> = {};
      const updatedLocalMods: LocalMod[] = [];
      const seedEntries: SeedManifestEntry[] = [];

      for (const mod of localMods) {
        const manifestEntry = manifest.mods[mod.remoteId];

        if (manifestEntry) {
          const currentVpks = installedVpksFromManifest(
            manifestEntry,
            locators,
          );

          if (currentVpks.length > 0) {
            updatedEnabledMods[mod.remoteId] = {
              remoteId: mod.remoteId,
              enabled: true,
              lastModified: new Date(),
            };

            updatedLocalMods.push({
              ...mod,
              status: ModStatus.Installed,
              installedVpks: currentVpks,
              installOrder: manifestEntry.order ?? mod.installOrder,
            });
          } else {
            if (manifestEntry.enabled) {
              logger
                .withMetadata({
                  profileId,
                  remoteId: mod.remoteId,
                  currentVpks: manifestEntry.currentVpks ?? [],
                  shard: manifestEntry.shard,
                  enabledVpkCount: locators.size,
                  enabledVpkSample: Array.from(locators).slice(0, 10),
                })
                .warn(
                  "Manifest entry marked enabled but no matching enabled VPKs on disk; treating as downloaded",
                );
            }

            updatedLocalMods.push({
              ...mod,
              status: ModStatus.Downloaded,
              installedVpks: [],
              installOrder: manifestEntry.order ?? mod.installOrder,
            });
          }

          continue;
        }

        const disabledVpksForMod = allVpks
          .filter(
            (vpk) =>
              vpk.shard === 1 && vpk.filename.startsWith(`${mod.remoteId}_`),
          )
          .map((vpk) => vpk.filename);
        const enabledVpkFilesForMod = allVpks.filter(
          (vpk) =>
            ENABLED_VPK_PATTERN.test(vpk.filename) &&
            (mod.installedVpks?.some((installedVpk) =>
              matchesInstalledVpk(installedVpk, vpk),
            ) ??
              false),
        );
        const enabledShards = new Set(
          enabledVpkFilesForMod.map((vpk) => vpk.shard),
        );
        const enabledShard =
          enabledShards.size === 1
            ? enabledVpkFilesForMod[0]?.shard
            : undefined;
        const enabledVpksForMod =
          enabledShard === undefined
            ? []
            : enabledVpkFilesForMod.map((vpk) => vpk.filename);

        const hasVpksInProfile =
          disabledVpksForMod.length > 0 || enabledVpksForMod.length > 0;

        if (!hasVpksInProfile) {
          // Mod doesn't have any VPKs in this profile
          updatedLocalMods.push(mod);
          continue;
        }

        // Check if the mod has enabled VPKs
        const hasEnabledVpks = enabledVpksForMod.length > 0;

        if (hasEnabledVpks) {
          // Mod is enabled in this profile
          updatedEnabledMods[mod.remoteId] = {
            remoteId: mod.remoteId,
            enabled: true,
            lastModified: new Date(),
          };

          if (mod.status === ModStatus.Downloaded) {
            updatedLocalMods.push({
              ...mod,
              status: ModStatus.Installed,
              installedVpks: enabledVpksForMod,
            });
          } else {
            updatedLocalMods.push({
              ...mod,
              installedVpks: enabledVpksForMod,
            });
          }

          seedEntries.push({
            modId: mod.remoteId,
            enabled: true,
            shard: enabledShard ?? 1,
            currentVpks: enabledVpksForMod,
            disabledVpks: [],
            originalVpkNames: [],
            order: mod.installOrder ?? null,
          });
        } else {
          // Mod has VPKs but they're disabled (prefixed)
          if (mod.status === ModStatus.Installed) {
            updatedLocalMods.push({
              ...mod,
              status: ModStatus.Downloaded,
            });
          } else {
            updatedLocalMods.push(mod);
          }

          seedEntries.push({
            modId: mod.remoteId,
            enabled: false,
            shard: 1,
            currentVpks: [],
            disabledVpks: disabledVpksForMod,
            originalVpkNames: [],
            order: mod.installOrder ?? null,
          });
        }
      }

      // A completed removal must not be seeded back from an older snapshot.
      if (get().profileSyncRevisions[profileId] !== revision) return;

      if (seedEntries.length > 0) {
        try {
          await invoke("seed_profile_vpk_manifest_entries", {
            profileFolder: profile.folderName,
            entries: seedEntries,
          });
          logger
            .withMetadata({ profileId, seedCount: seedEntries.length })
            .info("Seeded VPK manifest with legacy mod entries");
        } catch (seedError) {
          logger
            .withMetadata({ profileId })
            .withError(seedError)
            .warn("Failed to seed VPK manifest with legacy entries");
        }
      }

      set((state) => {
        if (state.profileSyncRevisions[profileId] !== revision) {
          logger
            .withMetadata({
              profileId,
              revision,
              current: state.profileSyncRevisions[profileId],
            })
            .info("Dropping stale profile sync result");
          return state;
        }

        const next = applyToModsInProfile(
          state,
          profileId,
          () => updatedLocalMods,
        );
        const nextProfile = next.profiles[profileId];
        if (!nextProfile) {
          return next;
        }

        logger
          .withMetadata({
            profileId,
            revision,
            vpkCount: allVpks.length,
            enabledCount: Object.keys(updatedEnabledMods).length,
          })
          .debug("Synced profile enabled mods");

        return {
          ...next,
          profiles: {
            ...next.profiles,
            [profileId]: {
              ...nextProfile,
              enabledMods: updatedEnabledMods,
            },
          },
        };
      });
    } catch (error) {
      logger
        .withMetadata({ profileId })
        .withError(error)
        .error("Failed to sync profile enabled mods");
    }
  },

  restoreModsFromManifest: () => {
    const run = reconciliationQueue.then(() => reconcileAllProfiles(set, get));
    reconciliationQueue = run.catch(() => []);
    return run;
  },

  syncProfilesWithFilesystem: async () => {
    const { isSyncingProfiles, isSwitching, profileReinstall } = get();
    if (isSyncingProfiles || isSwitching || profileReinstall === "active")
      return "skipped";
    set({ isSyncingProfiles: true });
    try {
      const filesystemFolders = await invoke<string[]>("list_profile_folders");
      const state = get();
      const normalizedState = normalizeRecoveredProfileIds(
        state.profiles,
        state.activeProfileId,
      );

      if (normalizedState.changed) {
        const sameProfile =
          normalizedState.activeProfileId === state.activeProfileId;
        set({
          profiles: normalizedState.profiles,
          activeProfileId: normalizedState.activeProfileId,
          profileReinstall: sameProfile ? state.profileReinstall : null,
          ownSkinPicks: sameProfile ? state.ownSkinPicks : [],
        });

        logger.info("Normalized recovered profile IDs from filesystem folders");
      }

      const { profiles, activeProfileId } = normalizedState;

      const filesystemFoldersSet = new Set(filesystemFolders);
      const knownFolders = new Set(
        Object.values(profiles)
          .map((p) => p.folderName)
          .filter((name): name is string => name !== null),
      );

      const unknownFolders = filesystemFolders.filter(
        (folder) => !knownFolders.has(folder),
      );

      const profilesToRemove: ProfileId[] = [];

      for (const [_, profile] of Object.entries(profiles)) {
        if (profile.isDefault) {
          continue;
        }

        if (
          profile.folderName &&
          !filesystemFoldersSet.has(profile.folderName)
        ) {
          profilesToRemove.push(profile.id as ProfileId);
        }
      }

      let result: ProfileSyncResult = "synced";
      if (
        profilesToRemove.includes(activeProfileId) ||
        state.pendingDefaultProfileSwitch
      ) {
        const { errors } = await get().switchToProfile(DEFAULT_PROFILE_ID);
        if (errors.length > 0) result = "failed";
      }

      if (profilesToRemove.length > 0) {
        logger
          .withMetadata({
            count: profilesToRemove.length,
            profileIds: profilesToRemove,
          })
          .info("Removing profiles that no longer exist in filesystem");
      }
      if (unknownFolders.length > 0) {
        logger
          .withMetadata({
            count: unknownFolders.length,
            folders: unknownFolders,
          })
          .info("Syncing unknown profile folders to state");
      }
      if (profilesToRemove.length === 0 && unknownFolders.length === 0) {
        return result;
      }

      // One update, from the store as it is now: a renamed folder removes and
      // recovers the same profile id, which keeps its mods and metadata.
      set((state) => {
        const newProfiles = { ...state.profiles };
        for (const profileId of profilesToRemove) {
          delete newProfiles[profileId];
        }

        for (const folderName of unknownFolders) {
          const { profileId, displayName } =
            getRecoveredProfileDetails(folderName);
          const existingProfile = state.profiles[profileId];

          newProfiles[profileId] = existingProfile
            ? {
                ...existingProfile,
                folderName,
                name: shouldReplaceRecoveredProfileName(existingProfile)
                  ? displayName
                  : existingProfile.name,
              }
            : {
                id: profileId,
                name: displayName,
                description: RECOVERED_PROFILE_DESCRIPTION,
                createdAt: new Date(),
                lastUsed: new Date(),
                enabledMods: {},
                isDefault: false,
                folderName,
                mods: [],
              };
        }

        if (!profilesToRemove.includes(state.activeProfileId)) {
          return { profiles: newProfiles };
        }
        // The fallback switch failed. The removed profile can't stay active,
        // even when its renamed folder recovers it: gameinfo.gi points at the old
        // folder until the pending switch to Default succeeds.
        const fallbackProfile =
          newProfiles[DEFAULT_PROFILE_ID] ?? createDefaultProfile();
        return {
          profiles: { ...newProfiles, [DEFAULT_PROFILE_ID]: fallbackProfile },
          ...activateProfile(DEFAULT_PROFILE_ID, fallbackProfile.mods),
          pendingDefaultProfileSwitch: true,
        };
      });

      if (unknownFolders.length > 0) {
        const recoveredIds = unknownFolders.map(
          (folderName) => getRecoveredProfileDetails(folderName).profileId,
        );
        logger
          .withMetadata({ count: new Set(recoveredIds).size })
          .info("Added unknown profiles to state");
      }
      return result;
    } catch (error) {
      logger.withError(error).error("Failed to sync profiles with filesystem");
      return "failed";
    } finally {
      set({ isSyncingProfiles: false });
    }
  },
});
