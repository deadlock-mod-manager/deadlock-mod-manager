import type { PresencePhases } from "@deadlock-mods/deadlock-discord-presence";
import { z } from "zod";
import {
  DEFAULT_PRESENCE_SETUP,
  EMPTY_PHASE_SETTINGS,
  EMPTY_PHASES,
  PRESENCE_PHASE_KEYS,
} from "@/lib/game-presence/constants";
import { isPhaseCustomized } from "@/lib/game-presence/setup";
import logger from "@/lib/logger";
import { BACKUP_MODES, type BackupMode } from "@/types/backup";
import { isPlainObject } from "./merge";

type MutableState = Record<string, unknown>;

export type MigrationStep = {
  to: number;
  label: string;
  apply: (state: MutableState) => void;
};

// Each step represents one version bump. Steps must be idempotent: re-running a
// step against state that already satisfies its post-condition must be a no-op
// (use ??= or shape guards rather than unconditional assignment) so that
// bumping the store version to re-run prior steps for already-migrated users
// is safe.
//
// A brand-new top-level key does NOT need a step: buildPersistMerge seeds from
// the slice defaults and only overlays keys present in the persisted blob, so a
// key the blob has never seen keeps its default. Several steps below predate
// that merge and are redundant; they are kept because removing one would strand
// users mid-chain. Add a step when the merge cannot cover the change:
//   - renaming, removing, or transforming an existing key
//   - a new field inside an already-persisted object that is not listed in a
//     slice's deepMergeKeys, since the persisted object wins wholesale
//   - a one-shot data reset
export const MIGRATION_STEPS: readonly MigrationStep[] = [
  {
    to: 2,
    label: "add-profiles-system",
    apply: (state) => {
      if (isPlainObject(state.profiles)) {
        return;
      }
      const now = new Date();
      const enabledMods: Record<
        string,
        { remoteId: string; enabled: boolean; lastModified: Date }
      > = {};
      if (Array.isArray(state.localMods)) {
        for (const mod of state.localMods) {
          if (!isPlainObject(mod)) continue;
          if (mod.status === "installed" && typeof mod.remoteId === "string") {
            enabledMods[mod.remoteId] = {
              remoteId: mod.remoteId,
              enabled: true,
              lastModified: now,
            };
          }
        }
      }
      state.profiles = {
        default: {
          id: "default",
          name: "Default Profile",
          description: "The default mod profile",
          createdAt: now,
          lastUsed: now,
          enabledMods,
          isDefault: true,
        },
      };
      state.activeProfileId ??= "default";
      state.isSwitching ??= false;
    },
  },
  {
    to: 3,
    label: "add-foldername-to-profiles",
    apply: (state) => {
      if (!isPlainObject(state.profiles)) return;
      for (const [profileId, profile] of Object.entries(state.profiles)) {
        if (!isPlainObject(profile)) continue;
        if (profile.folderName !== undefined) continue;
        if (profileId === "default" || profile.isDefault === true) {
          profile.folderName = null;
          continue;
        }
        const profileName =
          typeof profile.name === "string" ? profile.name : "profile";
        const sanitizedName = profileName
          .toLowerCase()
          .replace(/[^a-z0-9-_]/g, "-")
          .replace(/^-+|-+$/g, "");
        profile.folderName = `${profileId}_${sanitizedName}`;
      }
    },
  },
  {
    to: 4,
    label: "add-mods-array-to-profiles",
    apply: (state) => {
      if (!isPlainObject(state.profiles)) return;
      const activeProfileId =
        typeof state.activeProfileId === "string"
          ? state.activeProfileId
          : null;
      const localMods = Array.isArray(state.localMods) ? state.localMods : [];
      for (const [profileId, profile] of Object.entries(state.profiles)) {
        if (!isPlainObject(profile)) continue;
        if (Array.isArray(profile.mods)) continue;
        profile.mods = profileId === activeProfileId ? [...localMods] : [];
      }
    },
  },
  {
    to: 5,
    label: "add-crosshair-history",
    apply: (state) => {
      state.activeCrosshairHistory ??= [];
    },
  },
  {
    to: 6,
    label: "add-active-crosshair-field",
    apply: (state) => {
      if ("activeCrosshair" in state) return;
      const history = state.activeCrosshairHistory;
      state.activeCrosshair =
        Array.isArray(history) && history.length > 0 ? history[0] : null;
    },
  },
  {
    to: 7,
    label: "add-crosshair-filters-field",
    apply: (state) => {
      if (isPlainObject(state.crosshairFilters)) return;
      state.crosshairFilters = {
        selectedHeroes: [],
        selectedTags: [],
        currentSort: "last updated",
        filterMode: "include",
        searchQuery: "",
      };
    },
  },
  {
    to: 8,
    label: "add-linux-gpu-optimization-field",
    apply: (state) => {
      state.linuxGpuOptimization ??= "auto";
    },
  },
  {
    to: 9,
    label: "rename-filter-fields-add-hide-outdated",
    apply: (state) => {
      const modsFilters = state.modsFilters;
      if (!isPlainObject(modsFilters)) return;
      if ("showAudioOnly" in modsFilters) {
        modsFilters.hideAudio ??= false;
        delete modsFilters.showAudioOnly;
      }
      if ("showNSFW" in modsFilters) {
        modsFilters.hideNSFW ??= false;
        delete modsFilters.showNSFW;
      }
      modsFilters.hideOutdated ??= false;
    },
  },
  {
    to: 10,
    label: "reset-stuck-installing-mods",
    apply: (state) => {
      const resetInstalling = (mod: unknown) => {
        if (!isPlainObject(mod)) return;
        if (mod.status === "installing") {
          mod.status = "downloaded";
        }
      };
      if (Array.isArray(state.localMods)) {
        for (const mod of state.localMods) resetInstalling(mod);
      }
      if (isPlainObject(state.profiles)) {
        for (const profile of Object.values(state.profiles)) {
          if (!isPlainObject(profile)) continue;
          if (!Array.isArray(profile.mods)) continue;
          for (const mod of profile.mods) resetInstalling(mod);
        }
      }
    },
  },
  {
    to: 11,
    label: "selectedDownload-to-selectedDownloads",
    apply: (state) => {
      const migrate = (mod: unknown) => {
        if (!isPlainObject(mod)) return;
        const selectedDownload = mod.selectedDownload;
        if (selectedDownload && !mod.selectedDownloads) {
          mod.selectedDownloads = [selectedDownload];
          delete mod.selectedDownload;
        }
      };
      if (Array.isArray(state.localMods)) {
        for (const mod of state.localMods) migrate(mod);
      }
      if (isPlainObject(state.profiles)) {
        for (const profile of Object.values(state.profiles)) {
          if (!isPlainObject(profile)) continue;
          if (!Array.isArray(profile.mods)) continue;
          for (const mod of profile.mods) migrate(mod);
        }
      }
    },
  },
  {
    to: 12,
    label: "linux-gpu-optimization-tristate",
    apply: (state) => {
      const current = state.linuxGpuOptimization;
      if (current === true) {
        state.linuxGpuOptimization = "auto";
      } else if (current === false) {
        state.linuxGpuOptimization = "off";
      } else if (current !== "auto" && current !== "on" && current !== "off") {
        state.linuxGpuOptimization = "auto";
      }
    },
  },
  {
    to: 13,
    label: "add-backup-settings",
    apply: (state) => {
      state.backupEnabled ??= true;
      state.maxBackupCount ??= 5;
    },
  },
  {
    to: 14,
    label: "add-fileserver-settings",
    apply: (state) => {
      state.fileserverPreference ??= "default";
      if (!isPlainObject(state.fileserverLatencyMs)) {
        state.fileserverLatencyMs = {};
      }
    },
  },
  {
    to: 15,
    label: "mods-filters-audio-map-quick-filter",
    apply: (state) => {
      const modsFilters = state.modsFilters;
      if (!isPlainObject(modsFilters)) return;
      if ("hideAudio" in modsFilters) {
        const hideAudio = modsFilters.hideAudio;
        modsFilters.audioQuickFilter ??= hideAudio === true ? "exclude" : "off";
        delete modsFilters.hideAudio;
      } else {
        modsFilters.audioQuickFilter ??= "off";
      }
      if ("hideMap" in modsFilters) {
        const hideMap = modsFilters.hideMap;
        modsFilters.mapQuickFilter ??= hideMap === true ? "exclude" : "off";
        delete modsFilters.hideMap;
      } else {
        modsFilters.mapQuickFilter ??= "off";
      }
    },
  },
  {
    to: 16,
    label: "add-proxy-config",
    apply: (state) => {
      if (isPlainObject(state.proxyConfig)) return;
      state.proxyConfig = {
        enabled: false,
        protocol: "http",
        host: "",
        port: 8080,
        authEnabled: false,
        username: "",
        password: "",
        noProxy: "",
      };
    },
  },
  {
    to: 17,
    label: "add-occult-geometry-toggles",
    apply: (state) => {
      state.showOccultGeometry ??= true;
      state.animateOccultGeometry ??= true;
    },
  },
  {
    to: 18,
    label: "reset-detected-hero",
    apply: (state) => {
      // One-shot reset, keeping the original v17->v18 semantics: clear
      // detectedHero across mods and profile mods so the parser re-runs.
      // This is not idempotent across re-runs of the same step, but the
      // step only fires when fromVersion < 18, and bumping to 19 will not
      // re-trigger it (steps run only once per persisted version).
      const stripDetected = (mod: unknown) => {
        if (!isPlainObject(mod)) return;
        delete mod.detectedHero;
      };
      if (Array.isArray(state.localMods)) {
        for (const mod of state.localMods) stripDetected(mod);
      }
      if (isPlainObject(state.profiles)) {
        for (const profile of Object.values(state.profiles)) {
          if (!isPlainObject(profile)) continue;
          if (!Array.isArray(profile.mods)) continue;
          for (const mod of profile.mods) stripDetected(mod);
        }
      }
    },
  },
  {
    to: 19,
    label: "add-hero-parser-interval",
    apply: (state) => {
      // Fixes the duplicate `if (version <= 15)` block at the bottom of the
      // pre-refactor migrate(): it was assigning unconditionally and re-firing
      // on every hydrate from <v15, silently overwriting any user-set value.
      // Bumped to v19 so it runs exactly once for users currently at v18.
      state.heroParserIntervalSeconds ??= 30;
    },
  },
  {
    to: 20,
    label: "add-mod-favorites",
    apply: (state) => {
      if (Array.isArray(state.favorites)) return;
      state.favorites = [];
    },
  },
  {
    to: 21,
    label: "enable-themes-plugin",
    apply: (state) => {
      if (!isPlainObject(state.enabledPlugins)) return;
      const enabledPlugins = state.enabledPlugins as Record<string, boolean>;
      enabledPlugins.themes = true;
    },
  },
  {
    to: 22,
    label: "invert-sidebar-opacity",
    apply: (state) => {
      if (!isPlainObject(state.pluginSettings)) return;
      const themeSettings = state.pluginSettings.themes;
      if (!isPlainObject(themeSettings)) return;

      const customTheme = themeSettings.customTheme;
      if (
        isPlainObject(customTheme) &&
        typeof customTheme.sidebarOpacity === "number"
      ) {
        customTheme.sidebarOpacity = 100 - customTheme.sidebarOpacity;
      }

      const userThemes = themeSettings.userThemes;
      if (Array.isArray(userThemes)) {
        for (const theme of userThemes) {
          if (
            isPlainObject(theme) &&
            typeof theme.sidebarOpacity === "number"
          ) {
            theme.sidebarOpacity = 100 - theme.sidebarOpacity;
          }
        }
      }
    },
  },
  {
    to: 23,
    label: "add-telemetry-settings",
    apply: (state) => {
      if (isPlainObject(state.telemetrySettings)) return;
      state.telemetrySettings = {
        analyticsEnabled: false,
        hasSeenTelemetryPrompt: false,
      };
    },
  },
  {
    to: 24,
    label: "add-custom-steam-path-settings",
    apply: (state) => {
      state.useCustomSteamPath ??= false;
      state.steamPath ??= "";
    },
  },
  {
    to: 25,
    label: "remove-themes-plugin-switch",
    apply: (state) => {
      // Themes is alwaysEnabled now, so nothing reads this persisted switch.
      if (!isPlainObject(state.enabledPlugins)) return;
      delete state.enabledPlugins.themes;
    },
  },
  {
    to: 26,
    label: "namespace-gamebanana-sounds",
    apply: (state) => {
      const soundIds = collectLegacySoundIds(state);
      const remap = new Map(
        [...soundIds].map((remoteId) => [remoteId, `snd-${remoteId}`]),
      );

      migrateModArray(state.localMods, remap);
      if (isPlainObject(state.profiles)) {
        for (const profile of Object.values(state.profiles)) {
          if (!isPlainObject(profile)) continue;
          migrateModArray(profile.mods, remap);
          remapRecordKeys(profile.enabledMods, remap, true);
        }
      }

      remapRecordKeys(state.hiddenHeroMods, remap, false);
      remapRecordKeys(state.perItemNSFWOverrides, remap, false);
      if (Array.isArray(state.favorites)) {
        state.favorites = uniqueStrings(
          state.favorites.map((value) =>
            typeof value === "string" ? (remap.get(value) ?? value) : value,
          ),
        );
      }
      if (isPlainObject(state.stagedServers)) {
        for (const server of Object.values(state.stagedServers)) {
          if (!isPlainObject(server) || !Array.isArray(server.requiredModIds)) {
            continue;
          }
          server.requiredModIds = uniqueStrings(
            server.requiredModIds.map((value) =>
              typeof value === "string" ? (remap.get(value) ?? value) : value,
            ),
          );
        }
      }
      if (isPlainObject(state.scrollPositions)) {
        for (const [from, to] of remap) {
          const oldKey = `/mods/${from}`;
          const newKey = `/mods/${to}`;
          if (state.scrollPositions[oldKey] !== undefined) {
            state.scrollPositions[newKey] ??= state.scrollPositions[oldKey];
            delete state.scrollPositions[oldKey];
          }
        }
      }

      const pending = Array.isArray(state.pendingIdentityMigrations)
        ? state.pendingIdentityMigrations.filter(isIdentityMigration)
        : [];
      const pendingBySource = new Map(
        pending.map((migration) => [migration.from, migration]),
      );
      for (const [from, to] of remap) {
        pendingBySource.set(from, { from, to });
      }
      if (pendingBySource.size > 0) {
        state.pendingIdentityMigrations = [...pendingBySource.values()].sort(
          (left, right) => left.from.localeCompare(right.from),
        );
      }
    },
  },
  {
    to: 27,
    label: "mods-store-content-type",
    apply: (state) => {
      // The store's audio/map quick filters became the Mods/Sounds/Maps/WiPs
      // switcher. Keep an "only" choice; "exclude" is what the Mods tab does.
      const modsFilters = state.modsFilters;
      if (!isPlainObject(modsFilters)) return;
      if (!("contentType" in modsFilters)) {
        modsFilters.contentType =
          modsFilters.audioQuickFilter === "only"
            ? "sound"
            : modsFilters.mapQuickFilter === "only"
              ? "map"
              : "mod";
      }
      delete modsFilters.audioQuickFilter;
      delete modsFilters.mapQuickFilter;
    },
  },
  {
    to: 28,
    label: "active-profile-library-snapshot",
    apply: (state) => {
      // V1 updated localMods without updating the active profile's snapshot.
      // V2 mutations read that snapshot, so importing it unchanged loses the
      // installed files and statuses on the first enable/disable operation.
      const profileId = z.string().safeParse(state.activeProfileId);
      if (
        !Array.isArray(state.localMods) ||
        !isPlainObject(state.profiles) ||
        !profileId.success
      ) {
        return;
      }
      const profile = state.profiles[profileId.data];
      if (isPlainObject(profile)) {
        profile.mods = structuredClone(state.localMods);
      }
    },
  },
  {
    to: 29,
    label: "albums-to-collections",
    apply: (state) => {
      // The Albums tab became Collections.
      const modsFilters = state.modsFilters;
      if (isPlainObject(modsFilters) && modsFilters.contentType === "album") {
        modsFilters.contentType = "collection";
      }
    },
  },
  {
    to: 30,
    label: "experimental-feature-tour",
    apply: (state) => {
      state.experimentalTourDismissed ??= false;
    },
  },
  {
    to: 31,
    label: "drop-match-sync-notice-flag",
    apply: (state) => {
      delete state.hasSeenMatchSyncNotice;
    },
  },
  {
    to: 32,
    label: "add-profile-mod-groups",
    apply: (state) => {
      if (!isPlainObject(state.profiles)) return;
      for (const profile of Object.values(state.profiles)) {
        if (isPlainObject(profile)) profile.modGroups ??= [];
      }
    },
  },
  {
    to: 33,
    label: "enable-performance-configs",
    apply: (state) => {
      // Performance configs left the opt-in experiments; persisted toggles
      // still hold the old `false` default.
      if (isPlainObject(state.experimentalFeatures)) {
        state.experimentalFeatures["performance-configs"] = true;
      }
    },
  },
  {
    to: 34,
    label: "drop-pinned-fileservers",
    apply: (state) => {
      // Pinned file caches failed downloads for files they did not mirror, and
      // the picker that set them is gone.
      if (
        "fileserverPreference" in state &&
        state.fileserverPreference !== "auto"
      ) {
        state.fileserverPreference = "default";
      }
      delete state.fileserverLatencyMs;
    },
  },
  {
    to: 35,
    label: "drop-autoexec-launch-option",
    apply: (state) => {
      // Deadlock runs autoexec.cfg at every launch, so `-exec autoexec` ran it
      // a second time.
      if (isPlainObject(state.settings)) {
        delete state.settings["autoexec-launch-option"];
      }
    },
  },
  {
    to: 36,
    label: "rolling-date-filters",
    apply: (state) => {
      // The "Updated" and "Added" presets became 24 hours, 7, 14 and 28 days,
      // and a year, and Updated gained the custom range Added already had.
      // Past 3 months widens to a year so no results disappear.
      const modsFilters = state.modsFilters;
      if (!isPlainObject(modsFilters)) return;
      const timePeriods: Record<string, string> = {
        "past week": "7d",
        "past month": "28d",
        "past 3 months": "1y",
        "past year": "1y",
      };
      const timePeriod = modsFilters.timePeriod;
      if (
        !("updatedFilter" in modsFilters) &&
        typeof timePeriod === "string" &&
        timePeriod in timePeriods
      ) {
        modsFilters.updatedFilter = {
          period: timePeriods[timePeriod],
          from: "",
          to: "",
        };
      }
      delete modsFilters.timePeriod;
      const addedFilter = modsFilters.addedFilter;
      if (!isPlainObject(addedFilter)) return;
      const periods: Record<string, string> = {
        today: "24h",
        week: "7d",
        month: "28d",
      };
      const period = addedFilter.period;
      if (typeof period === "string" && period in periods) {
        addedFilter.period = periods[period];
      }
    },
  },
  {
    to: 37,
    label: "check-legacy-sound-favorites",
    apply: (state) => {
      // v26 only renamed sounds that were installed, so a favorited sound that
      // wasn't kept its bare id. Only the catalog can tell those from mods.
      if (!Array.isArray(state.favorites)) return;
      state.pendingSoundFavoriteChecks = state.favorites.filter(
        (value): value is string =>
          typeof value === "string" && LEGACY_GAMEBANANA_ID.test(value),
      );
    },
  },
  {
    to: 38,
    label: "backup-mode",
    apply: (state) => {
      // Update backups now hold only the mods being updated, so the on/off
      // switch became a mode. On keeps backing up every update.
      if (!("backupEnabled" in state)) return;
      if (!BACKUP_MODES.includes(state.backupMode as BackupMode)) {
        state.backupMode = state.backupEnabled === false ? "off" : "always";
      }
      delete state.backupEnabled;
    },
  },
  {
    to: 39,
    label: "background-plugin-to-setting",
    apply: (state) => {
      // The Background plugin became a theme setting and Flashbang was
      // removed. Only an enabled Background plugin carries its image over.
      const enabledPlugins = isPlainObject(state.enabledPlugins)
        ? state.enabledPlugins
        : {};
      const pluginSettings = isPlainObject(state.pluginSettings)
        ? state.pluginSettings
        : {};
      const background = pluginSettings.background;
      if (enabledPlugins.background === true && isPlainObject(background)) {
        const image =
          background.sourceType === "local"
            ? background.imageData
            : background.imageUrl;
        if (typeof image === "string" && image) {
          state.appBackground = {
            image,
            opacity:
              typeof background.opacity === "number" ? background.opacity : 25,
            blur: typeof background.blur === "number" ? background.blur : 0,
            includeSidebar: background.includeSidebar === true,
          };
        }
      }
      for (const id of ["background", "flashbang"]) {
        delete enabledPlugins[id];
        delete pluginSettings[id];
      }
    },
  },
  {
    to: 40,
    label: "player-stats-to-setting",
    apply: (state) => {
      // Stats and its Live tab left the experiments. Stats kept an off switch
      // under Privacy, so a user who had turned it off stays opted out.
      const features = state.experimentalFeatures;
      if (!isPlainObject(features)) return;
      if (features["player-stats"] === false) {
        state.playerStatsEnabled ??= false;
      }
      delete features["player-stats"];
      delete features["live-scoreboard"];
    },
  },
  {
    to: 41,
    label: "plugins-opt-in",
    apply: (state) => {
      if (isPlainObject(state.experimentalFeatures)) {
        state.experimentalFeatures.plugins ??= false;
      }
    },
  },
  {
    to: 42,
    label: "independent-background-surfaces",
    apply: (state) => {
      const background = state.appBackground;
      if (!isPlainObject(background)) return;
      background.includeTopBar ??= background.includeSidebar === true;
      background.includeBottomBar ??= background.includeSidebar === true;
    },
  },
  {
    to: 43,
    label: "optional-native-source-provenance",
    apply: (state) => {
      // Legacy identities and installed filenames remain unchanged. Missing
      // provenance means the existing GameBanana/local path, never a new source.
      const normalize = (mods: MutableState[string]) => {
        if (!Array.isArray(mods)) return;
        for (const mod of mods) {
          if (isPlainObject(mod) && mod.source === null) delete mod.source;
        }
      };
      normalize(state.localMods);
      if (isPlainObject(state.profiles)) {
        for (const profile of Object.values(state.profiles)) {
          if (isPlainObject(profile)) normalize(profile.mods);
        }
      }
    },
  },
  {
    to: 44,
    label: "perf-history-video-count",
    apply: (state) => {
      // History entries record how many video.txt settings an apply wrote.
      if (!Array.isArray(state.perfHistory)) return;
      for (const entry of state.perfHistory) {
        if (isPlainObject(entry)) entry.videoCount ??= null;
      }
    },
  },
  {
    to: 45,
    label: "rescan-detected-content",
    apply: (state) => {
      // The hero scan now also records whether a mod is sound-only, so clear
      // detectedHero once and let the background scan fill both in again.
      const reset = (mods: MutableState[string]) => {
        if (!Array.isArray(mods)) return;
        for (const mod of mods) {
          if (isPlainObject(mod)) delete mod.detectedHero;
        }
      };
      reset(state.localMods);
      if (isPlainObject(state.profiles)) {
        for (const profile of Object.values(state.profiles)) {
          if (isPlainObject(profile)) reset(profile.mods);
        }
      }
    },
  },
  {
    to: 46,
    label: "add-catalog-category-selections",
    apply: (state) => {
      for (const key of ["modsFilters", "mapsFilters"]) {
        const filters = state[key];
        if (isPlainObject(filters)) filters.selectedCategoryKeys ??= [];
      }
    },
  },
  {
    to: 47,
    label: "remove-occult-geometry",
    apply: (state) => {
      delete state.showOccultGeometry;
      delete state.animateOccultGeometry;
    },
  },
  {
    to: 48,
    label: "player-stats-to-optional-feature",
    apply: (state) => {
      // The Player Stats switch became the Stats entry in the optional
      // features; a user who turned it off stays opted out.
      if (state.playerStatsEnabled === false) {
        const features = isPlainObject(state.features) ? state.features : {};
        features.stats = false;
        state.features = features;
      }
      delete state.playerStatsEnabled;
    },
  },
  {
    to: 49,
    label: "graduate-flags-drop-tour",
    apply: (state) => {
      // Profiles, profile sharing and conflict detection are always on, and
      // the experimental tour is gone.
      delete state.experimentalTourDismissed;
      const features = state.experimentalFeatures;
      if (!isPlainObject(features)) return;
      delete features["profile-management"];
      delete features["profile-sharing"];
      delete features["conflict-detection"];
    },
  },
  {
    to: 50,
    label: "friend-skin-record-state",
    apply: (state) => {
      const records = state.friendSkinRecords;
      if (!Array.isArray(records)) return;
      for (const record of records) {
        if (!isPlainObject(record) || typeof record.state === "string") {
          continue;
        }
        record.state =
          record.swapPending !== true
            ? "settled"
            : record.restoreOnly === true
              ? "undoing"
              : "pending";
        delete record.swapPending;
        delete record.restoreOnly;
      }
    },
  },
  {
    to: 51,
    label: "scope-forge-permission-to-legacy-origins",
    apply: (state) => {
      if (!("forgeInstallEnabled" in state)) return;
      state.builderGrants ??=
        state.forgeInstallEnabled === true
          ? [
              {
                id: "deadlockforge",
                origins: [
                  "https://deadlockforge.net",
                  "https://www.deadlockforge.net",
                ],
              },
            ]
          : [];
      delete state.forgeInstallEnabled;
    },
  },
  {
    to: 52,
    label: "standalone-next-match-skins",
    apply: (state) => {
      // Disabling Squads used to suspend the experiment without clearing its switch.
      if ("hotSwapEnabled" in state) {
        state.hotSwapEnabled =
          state.hotSwapEnabled === true &&
          isPlainObject(state.experimentalFeatures) &&
          state.experimentalFeatures.squads === true;
      }
      // The old default was saved as true even for players who never used Squads.
      if ("squadsIconHud" in state) {
        state.squadsIconHud =
          state.hotSwapEnabled === true && state.squadsIconHud === true;
      }
      if (Array.isArray(state.ownSkinPicks)) {
        state.ownSkinPicks = state.hotSwapEnabled
          ? state.ownSkinPicks.filter(
              (pick) =>
                isPlainObject(pick) && pick.profileId === state.activeProfileId,
            )
          : [];
      }
    },
  },
  {
    to: 53,
    label: "remove-developer-mode",
    apply: (state) => {
      delete state.developerMode;
    },
  },
  {
    to: 54,
    label: "remove-linux-gpu-workaround",
    apply: (state) => {
      delete state.linuxGpuOptimization;
    },
  },
  {
    to: 55,
    label: "game-presence-presets",
    apply: (state) => {
      const phases = migratePresencePhases(state.gamePresenceTextTemplates);
      const heroOverrides = Object.fromEntries(
        Object.entries(
          isPlainObject(state.gamePresenceHeroOverrides)
            ? state.gamePresenceHeroOverrides
            : {},
        )
          .map(([hero, templates]) => [hero, migratePresencePhases(templates)])
          .filter(([, heroPhases]) => heroPhases !== null),
      );
      if (phases || Object.keys(heroOverrides).length > 0) {
        const id = "my-status";
        state.gamePresencePresets = [
          {
            id,
            name: "My status",
            setup: {
              ...DEFAULT_PRESENCE_SETUP,
              phases: phases ?? EMPTY_PHASES,
              heroOverrides,
            },
          },
        ];
        state.activeGamePresencePresetId = id;
      }
      delete state.gamePresenceTextTemplates;
      delete state.gamePresenceHeroOverrides;
    },
  },
  {
    to: 56,
    label: "remove-several-skins-setting",
    apply: (state) => {
      delete state.multipleSkinsEnabled;
    },
  },
];

/** null when nothing was customized. */
const migratePresencePhases = (
  templates: MutableState[string],
): PresencePhases | null => {
  if (!isPlainObject(templates)) return null;
  const phases = { ...EMPTY_PHASES };
  for (const key of PRESENCE_PHASE_KEYS) {
    const pair = templates[key];
    if (!isPlainObject(pair)) continue;
    phases[key] = {
      ...EMPTY_PHASE_SETTINGS,
      details: typeof pair.details === "string" ? pair.details : "",
      state: typeof pair.state === "string" ? pair.state : "",
    };
  }
  return PRESENCE_PHASE_KEYS.some((key) => isPhaseCustomized(phases[key]))
    ? phases
    : null;
};

const LEGACY_GAMEBANANA_ID = /^[1-9]\d*$/;

const collectLegacySoundIds = (state: MutableState): Set<string> => {
  const ids = new Set<string>();
  const collect = (mods: MutableState[string]) => {
    if (!Array.isArray(mods)) return;
    for (const mod of mods) {
      if (
        isPlainObject(mod) &&
        mod.isAudio === true &&
        typeof mod.remoteId === "string" &&
        LEGACY_GAMEBANANA_ID.test(mod.remoteId)
      ) {
        ids.add(mod.remoteId);
      }
    }
  };
  collect(state.localMods);
  if (isPlainObject(state.profiles)) {
    for (const profile of Object.values(state.profiles)) {
      if (isPlainObject(profile)) collect(profile.mods);
    }
  }
  return ids;
};

const migrateModArray = (
  mods: MutableState[string],
  remap: ReadonlyMap<string, string>,
) => {
  if (!Array.isArray(mods)) return;
  for (const mod of mods) {
    if (
      !isPlainObject(mod) ||
      mod.isAudio !== true ||
      typeof mod.remoteId !== "string"
    ) {
      continue;
    }
    const migrated = remap.get(mod.remoteId);
    if (migrated) mod.remoteId = migrated;
  }
};

const remapRecordKeys = (
  value: MutableState[string],
  remap: ReadonlyMap<string, string>,
  rewriteRemoteId: boolean,
): void => {
  if (!isPlainObject(value)) return;
  for (const [from, to] of remap) {
    if (!(from in value)) continue;
    const entry = value[from];
    value[to] ??= entry;
    if (
      rewriteRemoteId &&
      isPlainObject(value[to]) &&
      value[to].remoteId === from
    ) {
      value[to].remoteId = to;
    }
    delete value[from];
  }
};

const uniqueStrings = (
  values: MutableState[string][],
): MutableState[string][] =>
  values.filter(
    (value, index) =>
      typeof value !== "string" || values.indexOf(value) === index,
  );

const isIdentityMigration = (
  value: MutableState[string],
): value is { from: string; to: string } =>
  isPlainObject(value) &&
  typeof value.from === "string" &&
  typeof value.to === "string";

const STEP_TARGET_VERSIONS: readonly number[] = MIGRATION_STEPS.map(
  (step) => step.to,
);

export const LATEST_VERSION: number =
  STEP_TARGET_VERSIONS.length > 0 ? Math.max(...STEP_TARGET_VERSIONS) : 1;

const restoreSnapshot = (target: MutableState, snapshot: MutableState) => {
  for (const key of Object.keys(target)) {
    delete target[key];
  }
  Object.assign(target, snapshot);
};

// Wrapping migrate keeps a single bug from nuking the entire persisted store.
// Each step runs against a structuredClone snapshot so partial mutations from a
// throwing step are reverted, then the chain continues with the next step.
// If the top-level state isn't a plain object, return it unchanged so zustand's
// own merge step takes the slow path instead of triggering a full reset.
export const safeMigrate = (
  persistedState: unknown,
  fromVersion: number,
): unknown => {
  if (!isPlainObject(persistedState)) {
    logger
      .withMetadata({ fromVersion, type: typeof persistedState })
      .warn(
        "Persist migrate: persistedState is not a plain object, returning as-is",
      );
    return persistedState;
  }

  const state = persistedState;
  for (const step of MIGRATION_STEPS) {
    if (fromVersion >= step.to) continue;

    let snapshot: MutableState | null = null;
    try {
      snapshot = structuredClone(state);
    } catch (cloneError) {
      logger
        .withMetadata({
          migrationFrom: fromVersion,
          migrationTo: step.to,
          action: step.label,
        })
        .withError(cloneError)
        .warn(
          "Persist migration step: structuredClone failed; running step without snapshot guard",
        );
    }

    try {
      step.apply(state);
    } catch (error) {
      if (snapshot) {
        restoreSnapshot(state, snapshot);
      }
      logger
        .withMetadata({
          migrationFrom: fromVersion,
          migrationTo: step.to,
          action: step.label,
          reverted: snapshot !== null,
        })
        .withError(error)
        .error(
          "Persist migration step threw; reverted to pre-step snapshot and continuing",
        );
    }
  }

  return state;
};
