import { create } from "zustand";
import {
  createJSONStorage,
  persist,
  type StateStorage,
} from "zustand/middleware";
import logger from "@/lib/logger";
import { DEFAULT_PROFILE_ID } from "@/types/profiles";
import { buildPersistMerge } from "./merge";
import { LATEST_VERSION, safeMigrate } from "./migrate";
import { builderGrantsSchema } from "@/lib/builder-sites";
import {
  loadedSyncServerUrl,
  savedSyncServerUrl,
} from "@/lib/sync/dmm-squads-backend";
import {
  type BisectState,
  bisectDeepMergeKeys,
  createBisectSlice,
} from "./slices/bisect";
import {
  type CloudBackupsState,
  cloudBackupsDeepMergeKeys,
  createCloudBackupsSlice,
} from "./slices/cloud-backups";
import {
  type CrosshairState,
  createCrosshairSlice,
  crosshairDeepMergeKeys,
} from "./slices/crosshair";
import {
  createFeatureHintsSlice,
  featureHintsDeepMergeKeys,
  type FeatureHintsState,
} from "./slices/feature-hints";
import {
  createFavoritesSlice,
  favoritesDeepMergeKeys,
  type FavoritesState,
} from "./slices/favorites";
import {
  createGameSlice,
  gameDeepMergeKeys,
  type GameState,
} from "./slices/game";
import {
  createLaunchHealthSlice,
  type LaunchHealthState,
  launchHealthDeepMergeKeys,
} from "./slices/launch-health";
import {
  createModsSlice,
  modsDeepMergeKeys,
  type ModsState,
} from "./slices/mods";
import { createModGroupsSlice, type ModGroupsState } from "./slices/mod-groups";
import {
  createNetworkSlice,
  networkDeepMergeKeys,
  type NetworkState,
} from "./slices/network";
import {
  createNextMatchSkinsSlice,
  type NextMatchSkinsState,
} from "./slices/next-match-skins";
import {
  createPerformanceSlice,
  performanceDeepMergeKeys,
  type PerformanceState,
} from "./slices/performance";
import {
  createProfilesSlice,
  profilesDeepMergeKeys,
  type ProfilesState,
  repairMissingActiveProfile,
} from "./slices/profiles";
import {
  createScrollSlice,
  scrollDeepMergeKeys,
  type ScrollState,
} from "./slices/scroll";
import {
  createServerProfilesSlice,
  serverProfilesDeepMergeKeys,
  type ServerProfilesState,
} from "./slices/server-profiles";
import {
  createSettingsSlice,
  settingsDeepMergeKeys,
  type SettingsState,
} from "./slices/settings";
import {
  createStatsSlice,
  statsDeepMergeKeys,
  type StatsState,
} from "./slices/stats";
import {
  createSquadsSlice,
  squadsDeepMergeKeys,
  type SquadsState,
} from "./slices/squads";
import { createUISlice, uiDeepMergeKeys, type UIState } from "./slices/ui";
import stateStorage from "./storage";

export type State = ModsState &
  ModGroupsState &
  ProfilesState &
  ServerProfilesState &
  GameState &
  SettingsState &
  NetworkState &
  UIState &
  ScrollState &
  CrosshairState &
  FavoritesState &
  FeatureHintsState &
  StatsState &
  PerformanceState &
  LaunchHealthState &
  BisectState &
  CloudBackupsState &
  NextMatchSkinsState &
  SquadsState;

const allDeepMergeKeys = new Set<string>([
  ...modsDeepMergeKeys,
  ...profilesDeepMergeKeys,
  ...serverProfilesDeepMergeKeys,
  ...gameDeepMergeKeys,
  ...settingsDeepMergeKeys,
  ...networkDeepMergeKeys,
  ...uiDeepMergeKeys,
  ...scrollDeepMergeKeys,
  ...crosshairDeepMergeKeys,
  ...favoritesDeepMergeKeys,
  ...featureHintsDeepMergeKeys,
  ...statsDeepMergeKeys,
  ...performanceDeepMergeKeys,
  ...launchHealthDeepMergeKeys,
  ...bisectDeepMergeKeys,
  ...cloudBackupsDeepMergeKeys,
  ...squadsDeepMergeKeys,
]);

const persistMerge = buildPersistMerge(allDeepMergeKeys);

const partializeState = (state: State) => {
  const {
    modProgress: _modProgress,
    batchUpdateProgress: _batchUpdateProgress,
    isSwitching: _isSwitching,
    isSyncingProfiles: _isSyncingProfiles,
    profileReinstall: _profileReinstall,
    profileSyncRevisions: _profileSyncRevisions,
    showWhatsNew: _showWhatsNew,
    lastSeenVersion: _lastSeenVersion,
    forceShowWhatsNew: _forceShowWhatsNew,
    markVersionAsSeen: _markVersionAsSeen,
    setShowWhatsNew: _setShowWhatsNew,
    analysisResult: _analysisResult,
    analysisDialogOpen: _analysisDialogOpen,
    analysisTarget: _analysisTarget,
    heroDetection: _heroDetection,
    ...rest
  } = state;
  return {
    ...rest,
    syncServerUrl: savedSyncServerUrl(rest.syncServerUrl),
  };
};

type PersistedState = ReturnType<typeof partializeState>;

const arePersistedFieldsUnchanged = (
  prev: PersistedState,
  next: PersistedState,
): boolean => {
  const prevEntries = Object.entries(prev);
  const nextEntries = Object.entries(next);
  if (prevEntries.length !== nextEntries.length) {
    return false;
  }
  for (let i = 0; i < nextEntries.length; i++) {
    const [prevKey, prevValue] = prevEntries[i];
    const [nextKey, nextValue] = nextEntries[i];
    if (prevKey !== nextKey) {
      return false;
    }
    if (!Object.is(prevValue, nextValue)) {
      return false;
    }
  }
  return true;
};

const createPersistedStore = (storage: StateStorage) => {
  let merged = false;
  let lastPersistedSnapshot: PersistedState | null = null;
  let skipNextSetItem = false;
  const jsonStorage = createJSONStorage(() => storage);
  const persistStorage: typeof jsonStorage = jsonStorage
    ? {
        getItem: (key) => {
          merged = false;
          lastPersistedSnapshot = null;
          skipNextSetItem = false;
          return jsonStorage.getItem(key);
        },
        setItem: (key, value) => {
          if (!merged || skipNextSetItem) {
            skipNextSetItem = false;
            return;
          }
          return jsonStorage.setItem(key, value);
        },
        removeItem: (key) => {
          if (!merged) return;
          lastPersistedSnapshot = null;
          skipNextSetItem = false;
          return jsonStorage.removeItem(key);
        },
      }
    : undefined;
  return create<State>()(
    persist(
      (...a) => ({
        ...createModsSlice(...a),
        ...createModGroupsSlice(...a),
        ...createProfilesSlice(...a),
        ...createServerProfilesSlice(...a),
        ...createGameSlice(...a),
        ...createSettingsSlice(...a),
        ...createNetworkSlice(...a),
        ...createUISlice(...a),
        ...createScrollSlice(...a),
        ...createCrosshairSlice(...a),
        ...createFavoritesSlice(...a),
        ...createFeatureHintsSlice(...a),
        ...createStatsSlice(...a),
        ...createPerformanceSlice(...a),
        ...createLaunchHealthSlice(...a),
        ...createBisectSlice(...a),
        ...createCloudBackupsSlice(...a),
        ...createNextMatchSkinsSlice(...a),
        ...createSquadsSlice(...a),
      }),
      {
        name: "local-config",
        version: LATEST_VERSION,
        storage: persistStorage,
        skipHydration: true,
        migrate: safeMigrate,
        // Runs on every hydration, before the download manager scans for stale
        // statuses that it can only clear through the active profile.
        merge: (persisted, current) => {
          const state = persistMerge(persisted, current);
          state.builderGrants = builderGrantsSchema.parse(state.builderGrants);
          state.syncServerUrl = loadedSyncServerUrl(state.syncServerUrl);
          state.pendingDefaultProfileSwitch =
            state.activeProfileId === DEFAULT_PROFILE_ID &&
            state.pendingDefaultProfileSwitch === true;
          const repaired = repairMissingActiveProfile(state);
          // Zustand saves migrations after merge, before hasHydrated() is true.
          merged = true;
          return repaired;
        },
        onRehydrateStorage: () => (hydrated, error) => {
          if (error) {
            logger.withError(error).error("Persist rehydrate failed");
            return;
          }
          logger
            .withMetadata({
              hydratedKeys: hydrated ? Object.keys(hydrated).length : 0,
              version: LATEST_VERSION,
            })
            .debug("Persist rehydrate complete");
        },
        partialize: (state) => {
          const next = partializeState(state);
          // Ephemeral updates (such as download progress ticks) re-enter persist
          // with identical persisted slice references; skip JSON.stringify when
          // nothing persisted changed.
          if (
            merged &&
            lastPersistedSnapshot !== null &&
            arePersistedFieldsUnchanged(lastPersistedSnapshot, next)
          ) {
            skipNextSetItem = true;
          } else {
            skipNextSetItem = false;
            if (merged) {
              lastPersistedSnapshot = next;
            }
          }
          return next;
        },
      },
    ),
  );
};

type HotData = {
  persisted?: {
    storage: StateStorage;
    store: ReturnType<typeof createPersistedStore>;
  };
};

export const getPersistedStore = (storage: StateStorage, data?: HotData) => {
  // The storage module owns both the readiness promise and the write queue.
  if (data?.persisted?.storage === storage) return data.persisted.store;
  const store = createPersistedStore(storage);
  if (data) data.persisted = { storage, store };
  return store;
};

export const usePersistedStore = getPersistedStore(
  stateStorage,
  import.meta.hot?.data,
);
