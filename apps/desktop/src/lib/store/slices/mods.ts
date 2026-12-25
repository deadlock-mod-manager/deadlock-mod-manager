import {
  type HeroDetectionResult,
  resolveDetectedHeroLabel,
} from "@deadlock-mods/hero-parser";
import type { ModDto } from "@deadlock-mods/shared";
import type { StateCreator } from "zustand";
import { SortType } from "@/lib/constants";
import { nextSlowSince } from "@/lib/download/health";
import logger from "@/lib/logger";
import type { ShuffleSelection } from "@/lib/mods/hero-shuffle.types";
import { reorderFiles } from "@/lib/mods/vpk-load-order";
import { ModStatusStateMachine } from "@/lib/state-machines/mod-status";
import {
  type AnalyzeAddonsResult,
  type DownloadFailure,
  type DownloadSource,
  type LocalMod,
  type ModDownloadItem,
  type ModFileTree,
  ModStatus,
  type Progress,
  type UpdateProgress,
} from "@/types/mods";
import type { ProfileId } from "@/types/profiles";
import type { State } from "..";
import { sameVpkList } from "../utils/manifest-install-state";
import {
  applyToModsAndAllProfiles,
  applyToModsInProfile,
} from "../utils/mod-slice";

export type ModProgress = {
  percentage: number;
  speed?: number;
  source?: DownloadSource;
  /** Epoch ms since the speed has been below the slow threshold. */
  slowSince?: number;
  failure?: DownloadFailure;
};

export type HeroDetectionProgress = {
  status: "idle" | "scanning";
  current: number;
  total: number;
  currentModName: string | null;
};

export type IdentityMigration = {
  from: string;
  to: string;
};

export type AnalysisTarget = {
  profileFolder: string | null;
  registering: boolean;
};

export type ModsState = {
  localMods: LocalMod[];
  modProgress: Record<string, ModProgress>;
  batchUpdateProgress: UpdateProgress | null;
  defaultSort: SortType;
  /**
   * Mods the user took off a hero's list on the Hero Skins page. They stay in
   * the library and can be put back from there, they are just not listed.
   */
  hiddenHeroMods: Record<string, true>;
  /** Shuffle runs on modded launches. False with heroes in Shuffle means it is paused. */
  skinRandomizerEnabled: boolean;
  /** Whether a hero is in Shuffle. No entry: decided by the size of its pool. */
  shuffleHeroes: Record<string, boolean>;
  /**
   * What the user wore on a hero before Shuffle first replaced it, by profile
   * and hero, until it is put back on.
   */
  ownSkins: Record<ProfileId, Record<string, string[]>>;
  /** Skins in their hero's randomizer pool, by remoteId. */
  randomizerSkins: Record<string, true>;
  /** Heroes whose default look is one of the randomizer's outcomes. */
  randomizerDefaultHeroes: Record<string, true>;
  pendingIdentityMigrations: IdentityMigration[];
  // Analysis dialog state
  analysisResult: AnalyzeAddonsResult | null;
  analysisDialogOpen: boolean;
  /** The profile the analysis result describes, and whether Analyze is still registering what it found. */
  analysisTarget: AnalysisTarget | null;
  // Hero detection state (ephemeral)
  heroDetection: HeroDetectionProgress;

  setDefaultSort: (sortType: SortType) => void;
  addLocalMod: (
    mod: ModDto,
    additional?: Partial<LocalMod>,
    profileId?: ProfileId,
  ) => void;
  addIdentifiedLocalMod: (
    mod: ModDto,
    filePath: string,
    markAsInstalled?: boolean,
  ) => void;
  removeMod: (remoteId: string, profileId?: ProfileId) => void;
  setMods: (mods: LocalMod[]) => void;
  setModSource: (
    remoteId: string,
    source: NonNullable<LocalMod["source"]>,
    profileId?: ProfileId,
  ) => void;
  setModStatus: (
    remoteId: string,
    status: ModStatus,
    profileId?: ProfileId,
  ) => void;
  setModProgress: (remoteId: string, progress: Progress) => void;
  patchModProgress: (remoteId: string, patch: Partial<ModProgress>) => void;
  /** Records a finished update, so update checks compare against now. */
  markModUpdated: (
    remoteId: string,
    profileId?: ProfileId,
    status?: ModStatus.Installed | ModStatus.Downloaded,
    filesUpdatedAt?: ModDto["filesUpdatedAt"],
  ) => void;
  /** Restores the previous enablement when an update is interrupted. */
  restoreInterruptedUpdates: (
    remoteIds: ReadonlySet<string>,
    profileId?: ProfileId,
    previousStatuses?: ReadonlyMap<string, ModStatus>,
  ) => void;
  setBatchUpdateProgress: (progress: UpdateProgress | null) => void;
  clearMods: () => void;
  nukeModsState: (keepRemoteIds: string[], profileId?: ProfileId) => void;
  setInstalledVpks: (
    remoteId: string,
    vpks: string[],
    fileTree?: ModFileTree,
    profileId?: ProfileId,
  ) => void;
  /** The user accepted a squad download, so squad reception no longer removes it. */
  keepSquadDownload: (remoteId: string) => void;
  setSelectedDownloads: (
    remoteId: string,
    downloads: ModDownloadItem[],
    profileId?: ProfileId,
  ) => void;
  setModDownloads: (
    remoteId: string,
    downloads: ModDownloadItem[],
    profileId?: ProfileId,
  ) => void;
  setActiveVariantArchive: (
    remoteId: string,
    archiveName: string,
    profileId?: ProfileId,
  ) => void;
  skipModUpdate: (
    remoteId: string,
    updatedAt: number,
    profileId?: ProfileId,
    sourceRevision?: string,
  ) => void;
  getModProgress: (remoteId: string) => ModProgress | undefined;
  setAnalysisResult: (result: AnalyzeAddonsResult | null) => void;
  setAnalysisTarget: (target: AnalysisTarget | null) => void;
  /** Drops a file the user deleted or quarantined from the shown result. */
  removeAnalyzedAddon: (filePath: string) => void;
  setAnalysisDialogOpen: (open: boolean) => void;
  clearAnalysisDialog: () => void;
  setModOrder: (remoteId: string, order: number, profileId?: ProfileId) => void;
  reorderMods: (orderedRemoteIds: string[], profileId?: ProfileId) => void;
  updateModVpksAfterReorder: (
    vpkMappings: Array<[string, string[]]>,
    profileId?: ProfileId,
  ) => void;
  setModFileOrder: (remoteId: string, orderedNames: string[]) => void;
  getOrderedMods: () => LocalMod[];
  getNextInstallOrder: () => number;
  migrateLegacyMods: () => void;
  /** Null records a scan that failed, so the mod is not scanned again. */
  setDetectedHero: (
    remoteId: string,
    detection: HeroDetectionResult | null,
  ) => void;
  setDetectedHeroes: (
    entries: Array<{ remoteId: string; detection: HeroDetectionResult | null }>,
  ) => void;
  setHeroOverride: (
    remoteId: string,
    heroOverride: string | null | undefined,
  ) => void;
  clearAllDetectedHeroes: () => void;
  setHeroDetection: (progress: Partial<HeroDetectionProgress>) => void;
  hideHeroMod: (remoteId: string) => void;
  restoreHeroMod: (remoteId: string) => void;
  setChosenVpks: (remoteId: string, chosenVpks: string[]) => void;
  setSkinRandomizerEnabled: (enabled: boolean) => void;
  setShuffleSelection: (selection: ShuffleSelection) => void;
  /** Keeps what is saved already: later rolls are not the user's own pick. */
  saveOwnSkins: (
    profileId: ProfileId,
    skinsByHero: Record<string, string[]>,
  ) => void;
  dropOwnSkins: (profileId: ProfileId, hero: string) => void;
  setRandomizerSkins: (remoteIds: string[], included: boolean) => void;
  setRandomizerDefaultHeroes: (heroes: string[], included: boolean) => void;
  clearRandomizerSelection: () => void;
  completeIdentityMigrations: () => void;
};

export const modsDeepMergeKeys =
  [] as const satisfies readonly (keyof ModsState)[];

type ModsSliceStore = ModsState &
  Pick<State, "profiles" | "activeProfileId" | "bumpProfileSyncRevision">;

const withoutSquadMark = ({
  downloadedForSquad: _downloadedForSquad,
  ...mod
}: LocalMod): LocalMod => mod;

export const createModsSlice: StateCreator<
  ModsSliceStore,
  [],
  [],
  ModsState
> = (set, get) => ({
  localMods: [],
  modProgress: {},
  batchUpdateProgress: null,
  hiddenHeroMods: {},
  skinRandomizerEnabled: false,
  shuffleHeroes: {},
  ownSkins: {},
  randomizerSkins: {},
  randomizerDefaultHeroes: {},
  pendingIdentityMigrations: [],
  analysisResult: null,
  analysisDialogOpen: false,
  analysisTarget: null,
  heroDetection: { status: "idle", current: 0, total: 0, currentModName: null },

  completeIdentityMigrations: () => set({ pendingIdentityMigrations: [] }),

  defaultSort: SortType.LAST_UPDATED,
  setDefaultSort: (sortType: SortType) => set({ defaultSort: sortType }),
  addLocalMod: (mod, additional, requestedProfileId) => {
    get().bumpProfileSyncRevision(requestedProfileId ?? get().activeProfileId);
    set((state) => {
      const profileId = requestedProfileId ?? state.activeProfileId;
      const profile = state.profiles[profileId];
      const profileMods = profile?.mods ?? state.localMods;

      const existing = profileMods.find((m) => m.remoteId === mod.remoteId);
      if (existing && !existing.metadataPending) {
        return state;
      }

      const maxOrder =
        profileMods.length > 0
          ? Math.max(...profileMods.map((m) => m.installOrder ?? -1))
          : -1;
      const installOrder =
        additional?.installOrder ?? existing?.installOrder ?? maxOrder + 1;

      const effectiveStatus = additional?.status ?? ModStatus.Downloading;
      const newMod = {
        ...existing,
        ...mod,
        status: ModStatus.Downloading,
        installOrder,
        ...additional,
        metadataPending: false,
        downloadedAt:
          additional?.downloadedAt ??
          (effectiveStatus !== ModStatus.Downloading ? new Date() : undefined),
        selectedDownloads: additional?.selectedDownloads,
      };

      const nextMods = existing
        ? profileMods.map((item) => (item === existing ? newMod : item))
        : [...profileMods, newMod];
      if (profile) {
        return {
          localMods:
            state.activeProfileId === profileId ? nextMods : state.localMods,
          profiles: {
            ...state.profiles,
            [profileId]: { ...profile, mods: nextMods },
          },
        };
      }

      return {
        localMods: nextMods,
      };
    });
  },

  setModSource: (remoteId, source, requestedProfileId) => {
    const profileId = requestedProfileId ?? get().activeProfileId;
    get().bumpProfileSyncRevision(profileId);
    set((state) =>
      applyToModsInProfile(state, profileId, (mods) =>
        mods.map((mod) =>
          mod.remoteId === remoteId ? { ...mod, source } : mod,
        ),
      ),
    );
  },

  addIdentifiedLocalMod: (mod, filePath, markAsInstalled = true) =>
    set((state) => {
      logger
        .withMetadata({
          modId: mod.id,
          remoteId: mod.remoteId,
          name: mod.name,
          filePath,
          markAsInstalled,
          existingModCount: state.localMods.length,
        })
        .info("Adding identified local mod");

      if (state.localMods.some((m) => m.remoteId === mod.remoteId)) {
        logger
          .withMetadata({ remoteId: mod.remoteId })
          .info("Mod already exists in store, skipping");
        return state;
      }

      const maxOrder =
        state.localMods.length > 0
          ? Math.max(...state.localMods.map((m) => m.installOrder ?? -1))
          : -1;

      const fileName = filePath.split(/[\\/]/).pop() || filePath;
      const newMod = {
        ...mod,
        status: markAsInstalled ? ModStatus.Installed : ModStatus.Downloaded,
        downloadedAt: new Date(),
        installedVpks: markAsInstalled ? [fileName] : [],
        installOrder: markAsInstalled ? maxOrder + 1 : undefined,
        installedFileTree:
          markAsInstalled && filePath
            ? {
                files: [
                  {
                    name: fileName,
                    path: fileName,
                    size: 0,
                    is_selected: true,
                    archive_name: "",
                  },
                ],
                total_files: 1,
                has_multiple_files: false,
              }
            : undefined,
      };

      logger
        .withMetadata({
          modId: newMod.id,
          remoteId: newMod.remoteId,
          name: newMod.name,
        })
        .info("Adding new mod to store and enabling in current profile");

      const { activeProfileId, profiles } = state;
      const currentProfile = profiles[activeProfileId];

      if (currentProfile) {
        const profileEntry = {
          remoteId: mod.remoteId,
          enabled: true,
          lastModified: new Date(),
        };

        const updatedProfile = {
          ...currentProfile,
          enabledMods: {
            ...currentProfile.enabledMods,
            [mod.remoteId]: profileEntry,
          },
          mods: [...currentProfile.mods, newMod],
        };

        return {
          localMods: [...state.localMods, newMod],
          profiles: {
            ...state.profiles,
            [activeProfileId]: updatedProfile,
          },
        };
      }

      return {
        localMods: [...state.localMods, newMod],
      };
    }),

  setModStatus: (remoteId, status, requestedProfileId) => {
    const state = get();
    const profileId = requestedProfileId ?? state.activeProfileId;
    const mod = state.profiles[profileId]?.mods.find(
      (candidate) => candidate.remoteId === remoteId,
    );
    if (!mod) {
      logger.withMetadata({ remoteId }).error("Mod not found");
      return;
    }
    const validateStatus = ModStatusStateMachine.validateTransition(
      mod.status,
      status,
    );

    if (validateStatus.isErr()) {
      logger
        .withMetadata({ remoteId, status })
        .withError(validateStatus.error)
        .error("Invalid status transition");
      return;
    }

    get().bumpProfileSyncRevision(profileId);
    return set((state) =>
      applyToModsInProfile(state, profileId, (mods) =>
        mods.map((mod) => {
          if (mod.remoteId !== remoteId) return mod;
          return {
            ...mod,
            status,
            // A completed disable must not depend on watcher reconciliation.
            installedVpks:
              mod.status === ModStatus.Installed &&
              status === ModStatus.Downloaded
                ? []
                : mod.installedVpks,
            downloadedAt:
              (status === ModStatus.Downloaded &&
                mod.status !== ModStatus.Installed) ||
              (status === ModStatus.Installed && !mod.downloadedAt)
                ? new Date()
                : mod.downloadedAt,
          };
        }),
      ),
    );
  },

  markModUpdated: (
    remoteId,
    requestedProfileId,
    status = ModStatus.Installed,
    filesUpdatedAt,
  ) => {
    const profileId = requestedProfileId ?? get().activeProfileId;
    get().bumpProfileSyncRevision(profileId);
    set((state) =>
      applyToModsInProfile(state, profileId, (mods) =>
        mods.map((mod) =>
          mod.remoteId === remoteId
            ? {
                ...mod,
                downloadedAt: new Date(),
                status,
                filesUpdatedAt: filesUpdatedAt ?? mod.filesUpdatedAt,
              }
            : mod,
        ),
      ),
    );
  },

  restoreInterruptedUpdates: (
    remoteIds,
    requestedProfileId,
    previousStatuses,
  ) => {
    const profileId = requestedProfileId ?? get().activeProfileId;
    set((state) =>
      applyToModsInProfile(state, profileId, (mods) =>
        mods.map((mod) =>
          remoteIds.has(mod.remoteId) &&
          (mod.status === ModStatus.Downloading ||
            mod.status === ModStatus.Extracting)
            ? {
                ...mod,
                status:
                  previousStatuses?.get(mod.remoteId) ?? ModStatus.Installed,
              }
            : mod,
        ),
      ),
    );
  },

  removeMod: (remoteId, requestedProfileId) => {
    get().bumpProfileSyncRevision(requestedProfileId ?? get().activeProfileId);
    set((state) => {
      const profileId = requestedProfileId ?? state.activeProfileId;
      const isActive = profileId === state.activeProfileId;
      const newProgress = { ...state.modProgress };
      delete newProgress[remoteId];
      // Dropped along with the mod, so re-downloading it does not come back
      // already hidden from its hero.
      const { [remoteId]: _hidden, ...hiddenHeroMods } = state.hiddenHeroMods;

      const currentProfile = state.profiles[profileId];

      if (currentProfile) {
        const { [remoteId]: _removed, ...remainingEnabledMods } =
          currentProfile.enabledMods ?? {};

        const updatedProfile = {
          ...currentProfile,
          mods: currentProfile.mods.filter((mod) => mod.remoteId !== remoteId),
          enabledMods: remainingEnabledMods,
          modGroups: currentProfile.modGroups?.map((group) =>
            group.modIds.includes(remoteId)
              ? {
                  id: group.id,
                  name: group.name,
                  collapsed: group.collapsed,
                  randomize: group.randomize,
                  modIds: group.modIds.filter((id) => id !== remoteId),
                }
              : group,
          ),
        };

        return {
          localMods:
            state.activeProfileId === profileId
              ? state.localMods.filter((mod) => mod.remoteId !== remoteId)
              : state.localMods,
          modProgress: isActive ? newProgress : state.modProgress,
          hiddenHeroMods: isActive ? hiddenHeroMods : state.hiddenHeroMods,
          profiles: {
            ...state.profiles,
            [profileId]: updatedProfile,
          },
        };
      }

      if (!isActive) return state;
      return {
        localMods: state.localMods.filter((mod) => mod.remoteId !== remoteId),
        modProgress: newProgress,
        hiddenHeroMods,
      };
    });
  },

  setMods: (mods) => set({ localMods: mods }),

  clearMods: () => {
    get().bumpProfileSyncRevision(get().activeProfileId);
    set((state) => {
      const currentProfile = state.profiles[state.activeProfileId];

      return {
        localMods: [],
        modProgress: {},
        hiddenHeroMods: {},
        profiles: currentProfile
          ? {
              ...state.profiles,
              [state.activeProfileId]: {
                ...currentProfile,
                mods: [],
                enabledMods: {},
                modGroups: currentProfile.modGroups?.map((group) =>
                  group.modIds.length > 0
                    ? {
                        id: group.id,
                        name: group.name,
                        collapsed: group.collapsed,
                        randomize: group.randomize,
                        modIds: [],
                      }
                    : group,
                ),
              },
            }
          : state.profiles,
      };
    });
  },

  nukeModsState: (keepRemoteIds, requestedProfileId) => {
    get().bumpProfileSyncRevision(requestedProfileId ?? get().activeProfileId);
    return set((state) => {
      const profileId = requestedProfileId ?? state.activeProfileId;
      const isActive = profileId === state.activeProfileId;
      const keep = new Set(keepRemoteIds);
      const profile = state.profiles[profileId];
      const profileMods = profile?.mods ?? state.localMods;
      const nextProfileMods = profileMods.filter((mod) =>
        keep.has(mod.remoteId),
      );
      const localMods =
        state.activeProfileId === profileId ? nextProfileMods : state.localMods;
      const hiddenHeroMods = isActive
        ? Object.fromEntries(
            Object.entries(state.hiddenHeroMods).filter(([remoteId]) =>
              keep.has(remoteId),
            ),
          )
        : state.hiddenHeroMods;
      const modProgress = isActive ? {} : state.modProgress;

      logger
        .withMetadata({
          profileId,
          removed: profileMods.length - nextProfileMods.length,
          kept: nextProfileMods.length,
        })
        .info("Nuking mods state");

      if (!profile) {
        return { localMods, modProgress, hiddenHeroMods };
      }

      return {
        localMods,
        modProgress,
        hiddenHeroMods,
        profiles: {
          ...state.profiles,
          [profileId]: {
            ...profile,
            mods: nextProfileMods,
            modGroups: profile.modGroups?.map((group) => ({
              ...group,
              modIds: group.modIds.filter((id) => keep.has(id)),
            })),
            enabledMods: Object.fromEntries(
              Object.entries(profile.enabledMods).filter(([remoteId]) =>
                keep.has(remoteId),
              ),
            ),
          },
        },
      };
    });
  },

  setModProgress: (remoteId, progress) =>
    set((state) => {
      const previous = state.modProgress[remoteId];
      return {
        modProgress: {
          ...state.modProgress,
          [remoteId]: {
            percentage: progress?.percentage ?? 0,
            speed: progress?.transferSpeed,
            source: progress?.source ?? previous?.source,
            slowSince: nextSlowSince(
              previous?.slowSince,
              progress?.transferSpeed ?? 0,
              Date.now(),
            ),
          },
        },
      };
    }),

  patchModProgress: (remoteId, patch) =>
    set((state) => ({
      modProgress: {
        ...state.modProgress,
        [remoteId]: {
          ...(state.modProgress[remoteId] ?? { percentage: 0 }),
          ...patch,
        },
      },
    })),

  setBatchUpdateProgress: (progress) => set({ batchUpdateProgress: progress }),

  getModProgress: (remoteId) => get().modProgress[remoteId],

  setInstalledVpks: (remoteId, vpks, fileTree, requestedProfileId) => {
    get().bumpProfileSyncRevision(requestedProfileId ?? get().activeProfileId);
    return set((state) => {
      const profileId = requestedProfileId ?? state.activeProfileId;
      return applyToModsInProfile(state, profileId, (mods) =>
        mods.map((mod) =>
          mod.remoteId !== remoteId
            ? mod
            : {
                ...(vpks.length > 0 ? withoutSquadMark(mod) : mod),
                status: vpks.length > 0 ? ModStatus.Installed : mod.status,
                installedVpks: vpks,
                installedFileTree: fileTree,
                // Freshly installed VPKs replace whatever had gone missing.
                missingVpks: vpks.length > 0 ? [] : mod.missingVpks,
              },
        ),
      );
    });
  },

  keepSquadDownload: (remoteId) => {
    if (
      !get().localMods.some(
        (mod) => mod.remoteId === remoteId && mod.downloadedForSquad,
      )
    ) {
      return;
    }
    get().bumpProfileSyncRevision(get().activeProfileId);
    set((state) =>
      applyToModsInProfile(state, state.activeProfileId, (mods) =>
        mods.map((mod) =>
          mod.remoteId === remoteId && mod.downloadedForSquad
            ? withoutSquadMark(mod)
            : mod,
        ),
      ),
    );
  },

  setSelectedDownloads: (remoteId, downloads, requestedProfileId) =>
    set((state) => {
      const profileId = requestedProfileId ?? state.activeProfileId;
      return applyToModsInProfile(state, profileId, (mods) =>
        mods.map((mod) =>
          mod.remoteId === remoteId
            ? { ...mod, selectedDownloads: downloads }
            : mod,
        ),
      );
    }),

  setModDownloads: (remoteId, downloads, requestedProfileId) =>
    set((state) => {
      const profileId = requestedProfileId ?? state.activeProfileId;
      return applyToModsInProfile(state, profileId, (mods) =>
        mods.map((mod) =>
          mod.remoteId === remoteId ? { ...mod, downloads } : mod,
        ),
      );
    }),

  setActiveVariantArchive: (remoteId, archiveName, requestedProfileId) =>
    set((state) => {
      const profileId = requestedProfileId ?? state.activeProfileId;
      return applyToModsInProfile(state, profileId, (mods) =>
        mods.map((mod) =>
          mod.remoteId === remoteId
            ? { ...mod, activeVariantArchive: archiveName }
            : mod,
        ),
      );
    }),

  skipModUpdate: (remoteId, updatedAt, requestedProfileId, sourceRevision) =>
    set((state) => {
      const profileId = requestedProfileId ?? state.activeProfileId;
      return applyToModsInProfile(state, profileId, (mods) =>
        mods.map((mod) =>
          mod.remoteId === remoteId
            ? {
                ...mod,
                skippedUpdateAt: updatedAt,
                skippedSourceRevision: sourceRevision,
              }
            : mod,
        ),
      );
    }),

  setAnalysisResult: (result) => set({ analysisResult: result }),
  setAnalysisTarget: (target) => set({ analysisTarget: target }),
  // Matched by path, not by result: the file is gone whichever analysis shows it.
  removeAnalyzedAddon: (filePath) =>
    set((state) => {
      const result = state.analysisResult;
      if (!result) return state;
      const addons = result.addons.filter(
        (addon) => addon.filePath !== filePath,
      );
      return {
        analysisResult: {
          ...result,
          addons,
          totalCount:
            result.totalCount - (result.addons.length - addons.length),
        },
      };
    }),
  setAnalysisDialogOpen: (open) => set({ analysisDialogOpen: open }),
  clearAnalysisDialog: () =>
    set({
      analysisResult: null,
      analysisDialogOpen: false,
      analysisTarget: null,
    }),

  setModOrder: (remoteId, order, requestedProfileId) => {
    get().bumpProfileSyncRevision(requestedProfileId ?? get().activeProfileId);
    set((state) => {
      const profileId = requestedProfileId ?? state.activeProfileId;
      return applyToModsInProfile(state, profileId, (mods) =>
        mods.map((mod) =>
          mod.remoteId === remoteId ? { ...mod, installOrder: order } : mod,
        ),
      );
    });
  },

  reorderMods: (orderedRemoteIds, requestedProfileId) => {
    get().bumpProfileSyncRevision(requestedProfileId ?? get().activeProfileId);
    set((state) => {
      const profileId = requestedProfileId ?? state.activeProfileId;
      return applyToModsInProfile(state, profileId, (mods) =>
        mods.map((mod) => {
          const newOrder = orderedRemoteIds.indexOf(mod.remoteId);
          return newOrder < 0 || newOrder === mod.installOrder
            ? mod
            : { ...mod, installOrder: newOrder };
        }),
      );
    });
  },

  updateModVpksAfterReorder: (vpkMappings, requestedProfileId) => {
    get().bumpProfileSyncRevision(requestedProfileId ?? get().activeProfileId);
    set((state) => {
      const profileId = requestedProfileId ?? state.activeProfileId;
      const vpkMap = new Map(vpkMappings);
      const changed: {
        remoteId: string;
        oldVpks: string[] | undefined;
        newVpks: string[];
      }[] = [];
      // Callers pass every enabled mod. Keep the objects of mods whose files
      // kept their names, so their cards don't re-render, and log only the
      // renamed ones.
      const updateMods = (mods: typeof state.localMods) =>
        mods.map((mod) => {
          const newVpks = vpkMap.get(mod.remoteId);
          if (
            !newVpks ||
            (mod.installedVpks && sameVpkList(mod.installedVpks, newVpks))
          ) {
            return mod;
          }
          changed.push({
            remoteId: mod.remoteId,
            oldVpks: mod.installedVpks,
            newVpks,
          });
          return { ...mod, installedVpks: newVpks };
        });

      const next = applyToModsInProfile(state, profileId, updateMods);
      logger
        .withMetadata({
          mappingsCount: vpkMappings.length,
          mappings: vpkMappings.map(([remoteId, vpks]) => ({
            remoteId,
            vpkCount: vpks.length,
          })),
          changed,
        })
        .info("Updating mod VPK mappings after reorder");
      return next;
    });
  },

  setModFileOrder: (remoteId, orderedNames) => {
    get().bumpProfileSyncRevision(get().activeProfileId);
    set((state) =>
      applyToModsInProfile(state, state.activeProfileId, (mods) =>
        mods.map((mod) =>
          mod.remoteId === remoteId && mod.installedFileTree
            ? {
                ...mod,
                installedFileTree: {
                  ...mod.installedFileTree,
                  files: reorderFiles(
                    mod.installedFileTree.files,
                    orderedNames,
                  ),
                },
              }
            : mod,
        ),
      ),
    );
  },

  getOrderedMods: () => {
    const { localMods } = get();

    const installedMods = localMods.filter(
      (mod) =>
        mod.status === ModStatus.Installed &&
        mod.installedVpks &&
        mod.installedVpks.length > 0,
    );

    const modsWithOrder = installedMods.map((mod, index) =>
      Object.assign({}, mod, { installOrder: mod.installOrder ?? index }),
    );

    return modsWithOrder.sort((a, b) => {
      if (a.installOrder !== b.installOrder) {
        return (a.installOrder ?? 999) - (b.installOrder ?? 999);
      }
      const dateA = a.downloadedAt ? new Date(a.downloadedAt).getTime() : 0;
      const dateB = b.downloadedAt ? new Date(b.downloadedAt).getTime() : 0;
      return dateA - dateB;
    });
  },

  getNextInstallOrder: () => {
    const { localMods } = get();
    if (localMods.length === 0) return 0;

    const maxOrder = Math.max(
      ...localMods.map((mod) => mod.installOrder ?? -1),
    );
    return maxOrder + 1;
  },

  migrateLegacyMods: () => {
    set((state) => {
      const installedMods = state.localMods.filter(
        (mod) =>
          mod.status === ModStatus.Installed &&
          mod.installedVpks &&
          mod.installedVpks.length > 0,
      );

      const needsMigration = installedMods.some(
        (mod) => mod.installOrder === undefined,
      );

      if (!needsMigration) {
        return state;
      }

      logger
        .withMetadata({
          totalMods: state.localMods.length,
          installedMods: installedMods.length,
          modsToMigrate: installedMods.filter(
            (mod) => mod.installOrder === undefined,
          ).length,
        })
        .info("Migrating legacy installed mods without install order");

      const sortedInstalledMods = [...installedMods].sort((a, b) => {
        const dateA = a.downloadedAt ? new Date(a.downloadedAt).getTime() : 0;
        const dateB = b.downloadedAt ? new Date(b.downloadedAt).getTime() : 0;
        return dateA - dateB;
      });

      const modOrderUpdates = new Map<string, number>();
      sortedInstalledMods.forEach((mod, index) => {
        if (mod.installOrder === undefined) {
          modOrderUpdates.set(mod.remoteId, index);
        }
      });

      const migratedMods = state.localMods.map((mod) => {
        const newOrder = modOrderUpdates.get(mod.remoteId);
        return {
          ...mod,
          installOrder: newOrder !== undefined ? newOrder : mod.installOrder,
        };
      });

      logger
        .withMetadata({ migratedInstalledMods: modOrderUpdates.size })
        .info("Legacy mod migration completed");

      return {
        ...state,
        localMods: migratedMods,
      };
    });
  },

  setDetectedHero: (remoteId, detection) =>
    set((state) => {
      const updateMods = (mods: LocalMod[]) =>
        mods.map((mod) =>
          mod.remoteId === remoteId
            ? {
                ...mod,
                detectedHero: detection
                  ? resolveDetectedHeroLabel(detection)
                  : null,
                detectedContent: detection?.content ?? null,
                usesCriticalPaths:
                  detection?.usesCriticalPaths ?? mod.usesCriticalPaths,
              }
            : mod,
        );

      return applyToModsAndAllProfiles(state, updateMods);
    }),

  setDetectedHeroes: (entries) => {
    if (entries.length === 0) return;
    const byId = new Map(
      entries.map((entry) => [entry.remoteId, entry.detection]),
    );
    set((state) => {
      const updateMods = (mods: LocalMod[]) => {
        let changed = false;
        const next = mods.map((mod) => {
          if (!byId.has(mod.remoteId)) return mod;
          const detection = byId.get(mod.remoteId) ?? null;
          const detectedHero = detection
            ? resolveDetectedHeroLabel(detection)
            : null;
          const detectedContent = detection?.content ?? null;
          const usesCriticalPaths =
            detection?.usesCriticalPaths ?? mod.usesCriticalPaths;
          if (
            mod.detectedHero === detectedHero &&
            mod.detectedContent === detectedContent &&
            mod.usesCriticalPaths === usesCriticalPaths
          ) {
            return mod;
          }
          changed = true;
          return {
            ...mod,
            detectedHero,
            detectedContent,
            usesCriticalPaths,
          };
        });
        return changed ? next : mods;
      };

      return applyToModsAndAllProfiles(state, updateMods);
    });
  },

  setHeroOverride: (remoteId, heroOverride) =>
    set((state) => {
      const updateMods = (mods: LocalMod[]) =>
        mods.map((mod) => {
          if (mod.remoteId !== remoteId) return mod;

          if (heroOverride === undefined) {
            const { heroOverride: _heroOverride, ...nextMod } = mod;
            return nextMod;
          }

          return {
            ...mod,
            heroOverride,
          };
        });

      return applyToModsAndAllProfiles(state, updateMods);
    }),

  clearAllDetectedHeroes: () =>
    set((state) => {
      // oxlint-disable-next-line unicorn/consistent-function-scoping
      const updateMods = (mods: LocalMod[]) =>
        mods.map((mod) => ({
          ...mod,
          detectedHero: undefined,
          detectedContent: undefined,
        }));

      return applyToModsAndAllProfiles(state, updateMods);
    }),

  setHeroDetection: (progress) =>
    set((state) => ({
      heroDetection: { ...state.heroDetection, ...progress },
    })),

  hideHeroMod: (remoteId) =>
    set((state) => ({
      hiddenHeroMods: { ...state.hiddenHeroMods, [remoteId]: true },
    })),

  restoreHeroMod: (remoteId) =>
    set((state) => {
      const { [remoteId]: _hidden, ...hiddenHeroMods } = state.hiddenHeroMods;
      return { hiddenHeroMods };
    }),

  setChosenVpks: (remoteId, chosenVpks) =>
    set((state) =>
      applyToModsInProfile(state, state.activeProfileId, (mods) =>
        mods.map((mod) =>
          mod.remoteId === remoteId ? { ...mod, chosenVpks } : mod,
        ),
      ),
    ),

  setShuffleSelection: (selection) => set(selection),

  saveOwnSkins: (profileId, skinsByHero) =>
    set((state) => {
      const saved = state.ownSkins[profileId] ?? {};
      return Object.keys(skinsByHero).every((hero) => hero in saved)
        ? state
        : {
            ownSkins: {
              ...state.ownSkins,
              [profileId]: { ...skinsByHero, ...saved },
            },
          };
    }),

  dropOwnSkins: (profileId, hero) =>
    set((state) => {
      const { [hero]: _dropped, ...kept } = state.ownSkins[profileId] ?? {};
      return { ownSkins: { ...state.ownSkins, [profileId]: kept } };
    }),

  setSkinRandomizerEnabled: (enabled) =>
    set({ skinRandomizerEnabled: enabled }),

  setRandomizerSkins: (remoteIds, included) =>
    set((state) => ({
      randomizerSkins: toggleRecordKeys(
        state.randomizerSkins,
        remoteIds,
        included,
      ),
    })),

  setRandomizerDefaultHeroes: (heroes, included) =>
    set((state) => ({
      randomizerDefaultHeroes: toggleRecordKeys(
        state.randomizerDefaultHeroes,
        heroes,
        included,
      ),
    })),

  clearRandomizerSelection: () =>
    set({
      randomizerSkins: {},
      randomizerDefaultHeroes: {},
      shuffleHeroes: {},
    }),
});

const toggleRecordKeys = (
  record: Record<string, true>,
  keys: string[],
  included: boolean,
) => {
  const next = { ...record };
  for (const key of keys) {
    if (included) {
      next[key] = true;
    } else {
      delete next[key];
    }
  }
  return next;
};
