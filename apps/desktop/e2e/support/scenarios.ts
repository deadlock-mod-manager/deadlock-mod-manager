import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import type { CreatedWorld } from "./world";
import type { FixtureRoute, FixtureRequest } from "./fixture-server";
import {
  createCatalogRoutes,
  assertCatalogNetwork,
  CATALOG_MOD_ID,
} from "./gamebanana-fixtures";
import {
  assertCollectionNetwork,
  collectionRoutes,
} from "./collection-fixtures";
import {
  downloadRoutes,
  prepareDownloadWorld,
  assertDownloadNetwork,
} from "./download-fixtures";
import {
  prepareLibraryGroupsWorld,
  prepareOverflowGroupsWorld,
  preparePaginatedGroupsWorld,
  prepareGroupedIdentificationWorld,
} from "./library-groups-fixtures";
import {
  ALPHA,
  BETA,
  prepareInstalledProfiles,
  prepareProfileWorld,
} from "./profile-fixtures";
import { prepareGameinfoPreservationWorld } from "./gameinfo-preservation-fixtures";
import {
  hashRequests,
  prepareRescanAfterResetWorld,
  rescanAfterResetRoutes,
} from "./rescan-after-reset-fixtures";
import { importFailureRoutes } from "./profile-import-failure-fixtures";
import {
  assertDownloadOverlapsLookup,
  slowShareRoutes,
} from "./profile-import-download-fixtures";
import { shareRoutes } from "./profile-share-fixtures";
import {
  prepareProfileRestoreDuringSyncWorld,
  prepareProfileRestoreWorld,
  profileRestoreDuringSyncRoutes,
  profileRestoreRoutes,
} from "./profile-restore-fixtures";
import { prepareFileOrderWorld } from "./file-order-fixtures";
import { prepareProfileSwitchLeakWorld } from "./profile-switch-leak-fixtures";
import { prepareBrokenProfileWorld } from "./broken-profile-fixtures";
import {
  disabledFixRoutes,
  prepareCompatibilityFixWorld,
  prepareDisabledFixWorld,
} from "./compatibility-fix-fixtures";
import { prepareIdentifiedFixWorld } from "./compatibility-fix-identification-fixtures";
import { prepareParkedCopyWorld } from "./analyze-parked-copy-fixtures";
import {
  prepareReenabledFixWorld,
  reenabledFixRoutes,
} from "./compatibility-fix-reenabled-fixtures";
import {
  nukeChoicesRoutes,
  prepareReinstallChoicesWorld,
  reinstallChoicesRoutes,
} from "./reinstall-choices-fixtures";
import {
  assertNoInstallFailureDownloads,
  prepareInstallPreparationFailureWorld,
} from "./install-failure-fixtures";
import {
  FIXED_MOD as STATUS_FIXED_MOD,
  PLAIN_MOD as STATUS_PLAIN_MOD,
  RIVAL_MOD as STATUS_RIVAL_MOD,
  prepareFixedStatusWorld,
} from "./fixed-status-fixtures";
import {
  assertHealthUpdateNetwork,
  healthUpdateRoutes,
  prepareHealthUpdateWorld,
} from "./health-update-fixtures";
import { prepareConflictWorld } from "./conflict-fixtures";
import { repairRebuildScenarios } from "./repair-rebuild-scenarios";
import { prepareFilesystemWorld } from "./filesystem-fixtures";
import { prepareManifestRepairWorld } from "./manifest-repair-fixtures";
import { prepareModFolderRepairWorld } from "./mod-folder-repair-fixtures";
import {
  prepareGameinfoRecoveryWorld,
  VANILLA_GAMEINFO,
} from "./gameinfo-recovery-fixtures";
import { prepareMissingVpkWorld } from "./missing-vpk-fixtures";
import { prepareBrokenStateWorld } from "./broken-state-fixtures";
import {
  launchRepairRoutes,
  prepareLaunchRepairWorld,
} from "./launch-repair-fixtures";
import { prepareShardWorld } from "./shard-fixtures";
import { assertCrashEvidence } from "./filesystem-oracle";
import { assertNormalExit, assertInterruptedExit } from "./phase-evidence";
import { buildSyntheticVpk, writeSyntheticVpk } from "./vpk";
import { prepareLocalPartsWorld } from "./local-parts-fixtures";
import {
  assertUnknownAddonNetwork,
  prepareUnknownAddonWorld,
  unknownAddonRoutes,
} from "./analyze-known-files-fixtures";
import { prepareAnalyzeOrphansWorld } from "./analyze-orphans-fixtures";
import {
  matchedFileRoutes,
  prepareNonLoadedFileWorld,
  unknownFileRoutes,
} from "./non-loaded-file-fixtures";
import { createArchive } from "./archive-fixtures";
import { prepareExternalPluginWorld } from "./external-plugin-fixtures";
import { randomBytes } from "node:crypto";
import { contentRoutes, prepareContentWorld } from "./content-fixtures";
import { preparePresenceCache } from "./settings-fixtures";
import { grimoireRoutes, prepareGrimoireWorld } from "./interchange-fixtures";
import { prepareHeroSkinsWorld } from "./hero-skins-fixtures";
import { prepareFoundryWorld } from "./foundry-fixtures";
import { prepareHeroSwapWorld } from "./hero-swap-fixtures";
import {
  catalogRefreshRoutes,
  assertCatalogRefreshNetwork,
} from "./catalog-refresh-fixtures";
import {
  legacyCatalogRoutes,
  prepareLegacyCatalog,
} from "./catalog-upgrade-fixtures";
import { prepareOnboardingWorld } from "./onboarding-fixtures";
import { onboardingIdentifiedRoutes } from "./analysis-library-status-fixtures";
import {
  analyzeErrorsRoutes,
  assertAnalyzeErrorsNetwork,
  prepareAnalyzeErrorsWorld,
} from "./analyze-errors-fixtures";
import {
  libraryAuthorRoutes,
  legacyLibraryAuthorRoutes,
  prepareLegacyLibraryAuthorWorld,
} from "./library-author-fixtures";
import {
  detectedModRoutes,
  prepareDetectedModWorld,
} from "./detected-mod-fixtures";
import {
  multipakUpdateRoutes,
  updateRoutingRoutes,
  assertMultipakUpdateNetwork,
  assertUpdateRoutingNetwork,
} from "./multipak-update-fixtures";
import {
  variantNamesRoutes,
  assertVariantNamesNetwork,
} from "./variant-names-fixtures";
import {
  assertModOptionsVariantNetwork,
  modOptionsVariantRoutes,
  prepareModOptionsVariantWorld,
} from "./mod-options-variant-fixtures";
import {
  assertRenamedPacksNetwork,
  renamedPacksRoutes,
} from "./renamed-packs-fixtures";
import { monkeyRoutes, prepareMonkeyWorld } from "./monkey-fixtures";
import { monkeyStepCount, monkeyTimeoutMs } from "./monkey-plan";
import {
  appUpdateRoutes,
  prepareAppUpdateWorld,
  assertAppUpdateNetwork,
} from "./app-update-fixtures";
import {
  assertStatsDashboardNetwork,
  assertStatsItemsErrorNetwork,
  prepareStatsDashboardWorld,
  prepareStatsItemsErrorWorld,
  statsDashboardRoutes,
  statsItemsErrorRoutes,
} from "./stats-dashboard-fixtures";
import {
  networkDiagnosticsRoutes,
  prepareNetworkDiagnosticsWorld,
} from "./network-diagnostics-fixtures";
import { preparePerformanceWorld } from "./performance-fixtures";
import {
  prepareSquadsFriendsWorld,
  prepareSquadsReceptionWorld,
  friendModsRoutes,
  squadsFriendsRoutes,
  squadsReceptionRoutes,
} from "./squads-fixtures";

import {
  reliabilityRoutes,
  prepareReliabilityWorld,
  assertReliabilityNetwork,
} from "./reliability-fixtures";

export type Definition = {
  family: string;
  spec: string;
  phases: readonly string[];
  nativeInput: boolean;
  // Native picker and legacy ordering cases require FlaUI; group dragging also
  // supports X11. Some filesystem faults require Windows sharing semantics.
  platforms: readonly NodeJS.Platform[];
  coverage: "ui" | "ipc-recovery";
  routes: (id: string) => Promise<(origin: string) => readonly FixtureRoute[]>;
  prepare: (world: CreatedWorld, origin: string) => Promise<void>;
  exit: (phase: string) => "normal" | "crash" | "interrupt";
  verifyNetwork: (id: string, requests: readonly FixtureRequest[]) => void;
};
const defaults = {
  nativeInput: false,
  platforms: ["win32", "linux"],
  coverage: "ui",
  routes: async () => () => [],
  prepare: async () => {},
  exit: () => "normal",
  verifyNetwork: () => {},
} satisfies Partial<Definition>;
const smoke: Definition = {
  ...defaults,
  family: "smoke",
  spec: "about",
  phases: ["smoke"],
};
const local: Definition = {
  ...defaults,
  family: "local",
  spec: "local-mod-lifecycle",
  phases: ["import-toggle", "restart-delete"],
  nativeInput: true,
  platforms: ["win32"],
  prepare: async (world) => {
    await writeSyntheticVpk(
      path.join(world.directory, "fixtures", "e2e-local-mod.vpk"),
      [
        {
          path: "scripts/e2e-lifecycle.txt",
          contents: "DMM synthetic lifecycle fixture v1\n",
        },
      ],
    );
    await writeFile(
      path.join(world.configuration.roots.game, "protected.txt"),
      "Never change this game file\n",
    );
  },
};
// Mods close to a gigabyte exist; importing one used to crash from 100 MB.
const LARGE_MOD_BYTES = 1024 * 1024 * 1024;
// Picked and path-only dropped files come from the world's fixtures. A dropped
// File is read by the page, which may only read app data.
const localLarge = (
  fixtureDirectory: (world: CreatedWorld) => string,
): Definition => ({
  ...defaults,
  family: "local-large",
  spec: "local-mod-large",
  phases: ["import"],
  platforms: ["win32"],
  prepare: async (world) => {
    const directory = fixtureDirectory(world);
    await mkdir(directory, { recursive: true });
    const vpk = buildSyntheticVpk([
      {
        path: "materials/e2e-large.vtex_c",
        contents: randomBytes(LARGE_MOD_BYTES),
      },
    ]);
    await writeFile(path.join(directory, "large-mod.vpk"), vpk);
    await writeFile(
      path.join(directory, "large-mod.zip"),
      await createArchive({ "large-mod.vpk": vpk }),
    );
  },
});
const localLargeOnDisk = localLarge((world) =>
  path.join(world.directory, "fixtures"),
);
const localLargeInPage = localLarge((world) =>
  path.join(world.configuration.roots.appData, "e2e-drop"),
);
const profileRoutes = async () => () => [
  {
    method: "GET",
    path: "/api/v2/feature-flags",
    status: 200,
    body: "[]",
  },
];
const modRequirements: Definition = {
  ...defaults,
  family: "gamebanana",
  spec: "mod-requirements",
  phases: ["exercise", "restart"],
  routes: reliabilityRoutes,
  prepare: prepareReliabilityWorld,
  verifyNetwork: assertReliabilityNetwork,
};

const profiles: Definition = {
  ...defaults,
  family: "profiles",
  spec: "profiles-ordering",
  phases: ["reorder-switch", "restart-profiles"],
  nativeInput: true,
  platforms: ["win32"],
  routes: profileRoutes,
  prepare: async (world) => prepareProfileWorld(world),
};
const profileShare: Definition = {
  ...defaults,
  family: "profile-share",
  spec: "profiles-import-overlap",
  phases: ["import-overlap"],
  routes: shareRoutes,
};
const libraryGroups: Definition = {
  ...defaults,
  family: "library-groups",
  spec: "library-groups-organize",
  phases: ["organize", "restart-organize"],
  routes: profileRoutes,
  prepare: prepareLibraryGroupsWorld,
};
const conflicts: Definition = {
  ...defaults,
  family: "conflicts",
  spec: "conflicts",
  phases: ["resolve", "restart-conflicts"],
  routes: profileRoutes,
  prepare: async (world) => prepareConflictWorld(world),
};
const downloadFallback: Definition = {
  ...defaults,
  family: "gamebanana",
  spec: "download-fallback",
  phases: ["exercise", "restart"],
  routes: reliabilityRoutes,
  prepare: prepareReliabilityWorld,
  verifyNetwork: assertReliabilityNetwork,
};

const downloads: Definition = {
  ...defaults,
  family: "downloads",
  spec: "downloads",
  phases: ["transfer", "restart-download"],
  routes: async (id) => () => downloadRoutes(id),
  prepare: async (world, origin) =>
    prepareDownloadWorld(world, origin, world.configuration.caseId),
  verifyNetwork: assertDownloadNetwork,
};
// Pausing the first of two downloads lets the second one start.
const pauseQueue: Definition = {
  ...downloads,
  spec: "download-pause-queue",
  phases: ["pause"],
};
const crashAttribution: Definition = {
  ...defaults,
  family: "gamebanana",
  spec: "crash-attribution",
  phases: ["exercise", "restart"],
  routes: reliabilityRoutes,
  prepare: prepareReliabilityWorld,
  verifyNetwork: assertReliabilityNetwork,
};

const filesystem: Definition = {
  ...defaults,
  family: "filesystem",
  spec: "filesystem",
  phases: ["mutate", "restart-filesystem"],
  coverage: "ipc-recovery",
  routes: profileRoutes,
  prepare: async (world) => prepareFilesystemWorld(world),
};
const crash: Definition = {
  ...filesystem,
  exit: (phase) => (phase === "mutate" ? "crash" : "normal"),
};
const manifestRepair: Definition = {
  ...filesystem,
  spec: "manifest-repair",
  phases: ["repair", "restart-repair"],
  prepare: async (world) => prepareManifestRepairWorld(world),
};
const shards: Definition = {
  ...defaults,
  family: "shards",
  spec: "shards-library",
  phases: ["overflow", "restart-overflow"],
  routes: profileRoutes,
  prepare: prepareShardWorld,
};
const missingVpks: Definition = {
  ...defaults,
  family: "missing-vpks",
  spec: "missing-vpks",
  phases: ["detect-offline", "restart-offline"],
  routes: profileRoutes,
  prepare: async (world) => prepareMissingVpkWorld(world),
};
const catalog: Definition = {
  ...defaults,
  family: "gamebanana",
  spec: "gamebanana",
  phases: ["catalog-install", "restart-catalog"],
  routes: createCatalogRoutes,
  verifyNetwork: assertCatalogNetwork,
  prepare: async (world) => {
    await writeFile(
      path.join(world.configuration.roots.game, "protected.txt"),
      "Keep the synthetic game intact\n",
    );
  },
};
const catalogLifecycle: Definition = {
  ...catalog,
  spec: "gamebanana-lifecycle",
  phases: ["catalog-change", "restart-changed"],
};
const catalogDeleteParked: Definition = {
  ...catalog,
  spec: "gamebanana-delete-parked",
  phases: ["delete-parked", "restart-deleted"],
};
const queueError: Definition = {
  ...catalog,
  family: "downloads",
  spec: "downloads-queue-error",
  phases: ["download-button"],
  verifyNetwork: (_id: string, requests: readonly FixtureRequest[]) => {
    const pages = requests.filter((request) =>
      request.url.startsWith("/apiv11/Mod/900001/DownloadPage"),
    );
    if (pages.length !== 2)
      throw new Error(
        `Expected the file list and the queue to fetch the download page once each, saw ${pages.length}`,
      );
    if (requests.some((request) => request.url.startsWith("/dl/")))
      throw new Error("A refused download must not request its archive");
  },
};
const interchange: Definition = {
  ...defaults,
  family: "interchange",
  spec: "grimoire-import",
  phases: ["import", "restart-import", "reimport"],
  routes: grimoireRoutes,
  prepare: async (world) => prepareGrimoireWorld(world),
};
const settings: Definition = {
  ...defaults,
  family: "settings",
  spec: "settings",
  phases: ["configure", "restart-settings"],
  prepare: preparePresenceCache,
};
const heroSkins: Definition = {
  ...defaults,
  family: "skins",
  spec: "hero-skins",
  phases: ["active-skins"],
  routes: profileRoutes,
  prepare: async (world) => prepareHeroSkinsWorld(world),
};
const stats: Definition = {
  ...defaults,
  family: "stats",
  spec: "stats-default-layout",
  phases: ["default-layout"],
  routes: statsDashboardRoutes,
  prepare: prepareStatsDashboardWorld,
  verifyNetwork: assertStatsDashboardNetwork,
};
const squads: Definition = {
  ...defaults,
  family: "squads",
  spec: "squads-friends",
  phases: ["friends"],
  routes: squadsFriendsRoutes,
  prepare: prepareSquadsFriendsWorld,
};
const performance: Definition = {
  ...defaults,
  family: "performance",
  spec: "performance-video",
  phases: ["video"],
  prepare: preparePerformanceWorld,
};
const onboarding: Definition = {
  ...defaults,
  family: "onboarding",
  spec: "onboarding",
  phases: ["skip-analysis"],
  prepare: (world) => prepareOnboardingWorld(world, true),
  routes: async () => () => [
    {
      method: "POST",
      path: "/api/v2/vpk-analyse-hashes",
      status: 200,
      body: "[]",
    },
    {
      method: "GET",
      path: "/apiv11/Util/Fileservers",
      status: 200,
      body: '{"_aRecords":[]}',
    },
  ],
  verifyNetwork: (_id: string, requests: readonly FixtureRequest[]) => {
    if (
      !requests.some(
        (request) =>
          request.method === "POST" &&
          request.url.includes("/api/v2/vpk-analyse-hashes") &&
          request.responseStatus === 200,
      )
    )
      throw new Error("Onboarding never analyzed the existing VPK");
  },
};
const networkDiagnostics: Definition = {
  ...defaults,
  family: "diagnostics",
  spec: "network-diagnostics",
  phases: ["autotuning"],
  routes: networkDiagnosticsRoutes,
  prepare: prepareNetworkDiagnosticsWorld,
};
const apiStatusDegraded: Definition = {
  ...defaults,
  family: "diagnostics",
  spec: "api-status",
  phases: ["degraded"],
  routes: async () => () => [
    {
      method: "GET",
      path: "/",
      status: 200,
      body: JSON.stringify({
        status: "degraded",
        db: { alive: true },
        redis: { alive: false, configured: true },
        version: "e2e",
        spec: "e2e",
      }),
    },
  ],
};
const modUpdates: Definition = {
  ...defaults,
  family: "gamebanana",
  spec: "mod-updates",
  phases: ["exercise", "restart"],
  routes: reliabilityRoutes,
  prepare: prepareReliabilityWorld,
  verifyNetwork: assertReliabilityNetwork,
};

export const scenarios = {
  "gamebanana-mirror-fallback": downloadFallback,
  "gamebanana-default-fallback": downloadFallback,
  "gamebanana-crash-cause": crashAttribution,
  "library-groups-organize": libraryGroups,
  "library-groups-identification": {
    ...libraryGroups,
    spec: "library-groups-identification",
    phases: ["identify", "restart-identify"],
    routes: detectedModRoutes,
    prepare: prepareGroupedIdentificationWorld,
  },
  "addons-rescan-after-reset": {
    ...defaults,
    family: "addons-analysis",
    spec: "rescan-after-reset",
    phases: ["reset-rescan", "restart-rescan"],
    routes: rescanAfterResetRoutes,
    prepare: prepareRescanAfterResetWorld,
    verifyNetwork: (_id: string, requests: readonly FixtureRequest[]) => {
      // Only the hand-placed pak04 and the local import's pak03 may be looked
      // up: the catalog mods' files are already accounted for by the manifest.
      const lookups = hashRequests(requests).length;
      if (lookups !== 2)
        throw new Error(
          `Analyze looked up ${lookups} files by hash; expected exactly 2`,
        );
    },
  },
  "library-groups-pagination": {
    ...libraryGroups,
    spec: "library-groups-pagination",
    phases: ["paginate", "restart-paginate"],
    prepare: preparePaginatedGroupsWorld,
  },
  "library-groups-removal": {
    ...libraryGroups,
    spec: "library-groups-removal",
    phases: ["remove", "restart-remove"],
  },
  "library-groups-drag": {
    ...libraryGroups,
    spec: "library-groups-drag",
    phases: ["drag", "restart-drag"],
    nativeInput: true,
  },
  "library-groups-toggle": {
    ...libraryGroups,
    spec: "library-groups-toggle",
    phases: ["toggle", "restart-toggle"],
  },
  "library-groups-menu-overflow": {
    ...libraryGroups,
    spec: "library-groups-menu-overflow",
    phases: ["overflow"],
    prepare: prepareOverflowGroupsWorld,
  },
  monkey: {
    ...defaults,
    family: "monkey",
    spec: "monkey",
    phases: ["sequence", "restart-monkey"],
    routes: monkeyRoutes,
    prepare: prepareMonkeyWorld,
  },
  "gameinfo-readonly-launch": {
    ...defaults,
    family: "filesystem",
    spec: "gameinfo-recovery",
    phases: ["recover"],
    platforms: ["win32"],
    routes: profileRoutes,
    prepare: prepareGameinfoRecoveryWorld,
  },
  "gameinfo-preserve-search-paths": {
    ...defaults,
    family: "filesystem",
    spec: "gameinfo-preservation",
    phases: ["preserve", "restart-preserve"],
    prepare: prepareGameinfoPreservationWorld,
    routes: async () => () => [
      { method: "GET", path: "/api/v2/feature-flags", status: 200, body: "[]" },
      {
        method: "GET",
        path: "/artifacts/deadlock/gameinfo.gi",
        status: 200,
        body: VANILLA_GAMEINFO,
      },
    ],
  },
  "gameinfo-preserve-legacy-search-paths": {
    ...defaults,
    family: "filesystem",
    spec: "gameinfo-preservation",
    phases: ["preserve", "restart-preserve"],
    prepare: prepareGameinfoPreservationWorld,
    routes: async () => () => [
      { method: "GET", path: "/api/v2/feature-flags", status: 200, body: "[]" },
      {
        method: "GET",
        path: "/artifacts/deadlock/gameinfo.gi",
        status: 200,
        body: VANILLA_GAMEINFO,
      },
    ],
  },
  "addons-missing-enable": {
    ...defaults,
    family: "filesystem",
    spec: "gameinfo-recovery",
    phases: ["recover"],
    routes: profileRoutes,
    prepare: prepareGameinfoRecoveryWorld,
  },
  "gameinfo-reset-live": {
    ...defaults,
    family: "settings",
    spec: "gameinfo-recovery",
    phases: ["recover"],
    routes: async () => () => [
      { method: "GET", path: "/api/v2/feature-flags", status: 200, body: "[]" },
      {
        method: "GET",
        path: "/artifacts/deadlock/gameinfo.gi",
        status: 200,
        body: VANILLA_GAMEINFO,
      },
    ],
    prepare: prepareGameinfoRecoveryWorld,
  },
  "filesystem-mod-folder-repair": {
    ...filesystem,
    spec: "mod-folder-repair",
    phases: ["repair-folder", "restart-folder", "restart-restored-folder"],
    prepare: prepareModFolderRepairWorld,
  },
  "addons-folder-wiped": {
    ...defaults,
    family: "filesystem",
    spec: "addons-wipe",
    phases: ["seed-wipe", "recover-wipe", "restart-wipe"],
    prepare: prepareBrokenStateWorld,
    routes: () => createCatalogRoutes("gamebanana-single"),
  },
  "missing-vpks-launch": {
    ...defaults,
    family: "missing-vpks",
    spec: "launch-broken-state",
    phases: ["seed-launch", "launch-damaged", "restart-launch-damaged"],
    prepare: prepareBrokenStateWorld,
  },
  "missing-vpks-launch-partial": {
    ...defaults,
    family: "missing-vpks",
    spec: "launch-repair-partial",
    phases: ["repair-partial", "restart-repair-partial"],
    routes: launchRepairRoutes,
    prepare: prepareLaunchRepairWorld,
  },
  "missing-vpks-launch-relaunch-error": {
    ...defaults,
    family: "missing-vpks",
    spec: "launch-repair-partial",
    phases: ["relaunch-error"],
    routes: launchRepairRoutes,
    prepare: prepareLaunchRepairWorld,
  },
  "missing-vpks-launch-relaunch-missing": {
    ...defaults,
    family: "missing-vpks",
    spec: "launch-repair-partial",
    phases: ["relaunch-missing"],
    routes: launchRepairRoutes,
    prepare: prepareLaunchRepairWorld,
  },
  "gameinfo-reverted-launch": {
    ...defaults,
    family: "settings",
    spec: "launch-broken-state",
    phases: ["seed-launch", "launch-damaged", "restart-launch-damaged"],
    prepare: prepareBrokenStateWorld,
  },
  "catalog-refresh": {
    ...defaults,
    family: "catalog",
    spec: "catalog-refresh",
    phases: ["refresh"],
    routes: catalogRefreshRoutes,
    verifyNetwork: assertCatalogRefreshNetwork,
  },
  "library-author-legacy": {
    ...defaults,
    family: "navigation",
    spec: "library-author-navigation",
    phases: ["legacy-author-navigation"],
    routes: legacyLibraryAuthorRoutes,
    prepare: prepareLegacyLibraryAuthorWorld,
    verifyNetwork: (_id: string, requests: readonly FixtureRequest[]) => {
      const profiles = requests.filter((request) =>
        request.url.includes("/apiv11/Mod/920001/ProfilePage"),
      );
      const detail = requests.findIndex((request) =>
        request.url.includes("/apiv11/Mod/920001/ProfilePage"),
      );
      const author = requests.findIndex((request) =>
        request.url.includes("/api/v2/mod-authors/"),
      );
      if (profiles.length !== 1 || detail < 0 || author <= detail)
        throw new Error(
          "Legacy author navigation must resolve the mod once before opening its author",
        );
    },
  },
  "library-author-navigation": {
    ...defaults,
    family: "navigation",
    spec: "library-author-navigation",
    phases: ["author-navigation"],
    routes: libraryAuthorRoutes,
  },
  "gamebanana-detected-files": {
    ...defaults,
    family: "gamebanana",
    spec: "detected-mod",
    phases: ["detect-files", "restart-detected"],
    routes: detectedModRoutes,
    prepare: prepareDetectedModWorld,
    verifyNetwork: (_id: string, requests: readonly FixtureRequest[]) => {
      if (
        !requests.some(
          (request) =>
            request.method === "POST" &&
            request.url.includes("/api/v2/vpk-analyse-hashes") &&
            request.responseStatus === 200,
        )
      )
        throw new Error("Existing mod was never identified through analysis");
      const archiveRequests = requests.filter((request) =>
        request.url.includes("/dl/"),
      );
      if (
        archiveRequests.length !== 1 ||
        !archiveRequests[0].url.includes("/dl/910002")
      )
        throw new Error(
          "File management must download only the newly added optional archive once",
        );
    },
  },
  "analyze-orphans": {
    ...defaults,
    family: "analysis",
    spec: "analyze-orphans",
    phases: ["orphans", "restart-orphans"],
    routes: rescanAfterResetRoutes,
    prepare: prepareAnalyzeOrphansWorld,
  },
  "analyze-known-files": {
    ...defaults,
    family: "analysis",
    spec: "analyze-known-files",
    phases: ["add-files", "restart-known"],
    routes: unknownAddonRoutes,
    prepare: prepareUnknownAddonWorld,
    verifyNetwork: assertUnknownAddonNetwork,
  },
  "analysis-add-non-loaded-file": {
    ...defaults,
    family: "compatibility",
    spec: "non-loaded-file",
    phases: ["add-to-library"],
    routes: unknownFileRoutes,
    prepare: prepareNonLoadedFileWorld,
  },
  "analysis-match-non-loaded-file": {
    ...defaults,
    family: "compatibility",
    spec: "non-loaded-file",
    phases: ["analyze-match"],
    routes: matchedFileRoutes,
    prepare: prepareNonLoadedFileWorld,
  },
  "onboarding-skip-analysis": onboarding,
  "analyze-errors": {
    ...defaults,
    family: "analyze",
    spec: "analyze-errors",
    phases: ["analyze-errors"],
    routes: analyzeErrorsRoutes,
    prepare: prepareAnalyzeErrorsWorld,
    verifyNetwork: assertAnalyzeErrorsNetwork,
  },
  "onboarding-telemetry-default": {
    ...onboarding,
    prepare: (world: CreatedWorld) => prepareOnboardingWorld(world, false),
  },
  "onboarding-identified-addon": {
    ...onboarding,
    spec: "onboarding-identified",
    phases: ["identified-analysis"],
    routes: onboardingIdentifiedRoutes,
  },
  "content-blur": {
    ...settings,
    spec: "content-blur",
    phases: ["reveal-content", "restart-blur"],
    routes: contentRoutes,
    prepare: prepareContentWorld,
  },
  "content-visibility": {
    ...settings,
    spec: "content-visibility",
    phases: ["content-preferences", "restart-content"],
    routes: contentRoutes,
    prepare: prepareContentWorld,
  },
  "content-author-visibility": {
    ...settings,
    spec: "content-author-visibility",
    phases: ["author-preferences", "restart-author"],
    routes: contentRoutes,
    prepare: prepareContentWorld,
  },
  "game-launch-modes": {
    ...settings,
    spec: "game-launch",
    phases: ["launch-modes", "restart-launch"],
    routes: profileRoutes,
    prepare: async (world: CreatedWorld) => {
      await prepareProfileWorld(world);
      await preparePresenceCache(world);
    },
  },
  "settings-application": settings,
  "settings-privacy": settings,
  "settings-backups-presence": settings,
  "settings-language": settings,
  "settings-keybinds": {
    ...settings,
    spec: "keybinds",
    phases: ["configure", "restart-keybinds"],
  },
  "about-smoke": smoke,
  "window-pause": { ...smoke, spec: "window-pause", platforms: ["win32"] },
  "external-plugin": {
    ...smoke,
    spec: "external-plugin",
    prepare: prepareExternalPluginWorld,
  },
  "app-update-download": {
    ...defaults,
    family: "updater",
    spec: "app-update",
    phases: ["download"],
    routes: appUpdateRoutes,
    prepare: prepareAppUpdateWorld,
    verifyNetwork: assertAppUpdateNetwork,
  },
  "app-update-check-failure": {
    ...defaults,
    family: "updater",
    spec: "app-update",
    phases: ["check-failure"],
    routes: appUpdateRoutes,
    prepare: prepareAppUpdateWorld,
    verifyNetwork: assertAppUpdateNetwork,
  },
  "local-mod-lifecycle": local,
  "local-mod-name-recovery": {
    ...local,
    phases: ["import", "restart-delete"],
    nativeInput: false,
    platforms: ["win32", "linux"],
  },
  "local-mod-parts": {
    ...defaults,
    family: "local",
    spec: "local-mod-parts",
    phases: ["import-toggle", "restart"],
    prepare: prepareLocalPartsWorld,
  },
  "local-mod-large-picker-vpk": { ...localLargeOnDisk, nativeInput: true },
  "local-mod-large-picker-zip": { ...localLargeOnDisk, nativeInput: true },
  "local-mod-large-drop-vpk": localLargeInPage,
  "local-mod-large-drop-zip": localLargeInPage,
  "local-mod-large-drop-path-vpk": localLargeOnDisk,
  "local-mod-large-drop-path-zip": localLargeOnDisk,
  "profiles-import-overlap": profileShare,
  "profiles-restore-variant": {
    ...profileShare,
    family: "profiles",
    spec: "profiles-restore-variant",
    phases: ["restore-variant", "restart-restored-variant"],
    routes: profileRestoreRoutes,
    prepare: prepareProfileRestoreWorld,
  },
  "profiles-restore-during-sync": {
    ...profileShare,
    family: "profiles",
    spec: "profiles-restore-during-sync",
    phases: ["restore-during-sync"],
    routes: profileRestoreDuringSyncRoutes,
    prepare: prepareProfileRestoreDuringSyncWorld,
  },
  "profiles-reshare": {
    ...profileShare,
    spec: "profiles-reshare",
    phases: ["reshare"],
  },
  "profiles-import-failures": {
    ...profileShare,
    spec: "profiles-import-failures",
    phases: ["import-failures"],
    routes: importFailureRoutes,
  },
  "profiles-import-early-download": {
    ...profileShare,
    spec: "profiles-import-early-download",
    phases: ["import-early-download"],
    routes: slowShareRoutes,
    verifyNetwork: assertDownloadOverlapsLookup,
  },
  "profiles-pointer": profiles,
  "profiles-keyboard": profiles,
  "profiles-file-order": {
    ...defaults,
    family: "profiles",
    spec: "profiles-file-order",
    phases: ["reorder-files", "restart-file-order"],
    routes: profileRoutes,
    prepare: prepareFileOrderWorld,
  },
  "profiles-switch-leak": {
    ...defaults,
    family: "profiles",
    spec: "profiles-switch-leak",
    phases: ["switch-leak"],
    routes: profileRoutes,
    prepare: prepareProfileSwitchLeakWorld,
  },
  "conflicts-resolve": conflicts,
  "bisect-conflicts": {
    ...conflicts,
    spec: "bisect-conflicts",
    phases: ["bisect", "restart-restore"],
  },
  "conflicts-switch": {
    ...conflicts,
    spec: "model-conflict-switch",
    phases: ["switch", "restart-switch"],
  },
  "hero-swap": {
    ...conflicts,
    spec: "hero-swap",
    phases: ["swap", "restart-swap"],
    prepare: async (world) => prepareHeroSwapWorld(world),
  },
  "compatibility-fix-persistence": {
    ...defaults,
    family: "compatibility",
    spec: "compatibility-fix-persistence",
    phases: ["library-changes"],
    routes: profileRoutes,
    prepare: async (world) => prepareCompatibilityFixWorld(world),
  },
  "compatibility-fix-identification": {
    ...defaults,
    family: "compatibility",
    spec: "compatibility-fix-identification",
    phases: ["identify-fixed"],
    routes: detectedModRoutes,
    prepare: async (world) => prepareIdentifiedFixWorld(world),
    verifyNetwork: (_id: string, requests: readonly FixtureRequest[]) => {
      if (
        !requests.some(
          (request) =>
            request.method === "POST" &&
            request.url.includes("/api/v2/vpk-analyse-hashes") &&
            request.responseStatus === 200,
        )
      )
        throw new Error("The fixed mod was never identified through analysis");
    },
  },
  "compatibility-health-update": {
    ...defaults,
    family: "compatibility",
    spec: "compatibility-health-update",
    phases: ["update"],
    routes: healthUpdateRoutes,
    prepare: prepareHealthUpdateWorld,
    verifyNetwork: assertHealthUpdateNetwork,
  },
  ...repairRebuildScenarios({
    ...defaults,
    family: "compatibility",
    routes: profileRoutes,
  }),
  "fixed-status-reviewed": {
    ...defaults,
    family: "fixed-status",
    spec: "fixed-status-reviewed",
    phases: ["review", "restart-reviewed"],
    routes: profileRoutes,
    prepare: async (world) =>
      prepareFixedStatusWorld(world, [
        STATUS_FIXED_MOD,
        STATUS_RIVAL_MOD,
        STATUS_PLAIN_MOD,
      ]),
  },
  // The stand-in game is a Linux `sleep` (e2e/support/fake-game.ts).
  "fixed-status-game-exit": {
    ...defaults,
    family: "fixed-status",
    spec: "fixed-status-game-exit",
    phases: ["play"],
    platforms: ["linux"],
    routes: profileRoutes,
    prepare: async (world) =>
      prepareFixedStatusWorld(world, [STATUS_FIXED_MOD, STATUS_PLAIN_MOD]),
  },
  "compatibility-fix-reenabled": {
    ...defaults,
    family: "compatibility",
    spec: "compatibility-fix-reenabled",
    phases: ["reenable-fixed"],
    routes: reenabledFixRoutes,
    prepare: async (world) => prepareReenabledFixWorld(world),
  },
  "compatibility-analyze-parked-copy": {
    ...defaults,
    family: "compatibility",
    spec: "analyze-parked-copy",
    phases: ["analyze-parked"],
    routes: detectedModRoutes,
    prepare: async (world) => prepareParkedCopyWorld(world),
  },
  "compatibility-fix-disabled": {
    ...defaults,
    family: "compatibility",
    spec: "compatibility-fix-disabled",
    phases: ["disabled-mod"],
    routes: async () => disabledFixRoutes,
    prepare: async (world) => prepareDisabledFixWorld(world),
  },
  "compatibility-reinstall-keeps-choices": {
    ...defaults,
    family: "compatibility",
    spec: "reinstall-keeps-choices",
    phases: ["reinstall"],
    routes: reinstallChoicesRoutes,
    prepare: async (world) => prepareReinstallChoicesWorld(world),
  },
  "compatibility-reinstall-disabled-keeps-choices": {
    ...defaults,
    family: "compatibility",
    spec: "reinstall-disabled-keeps-choices",
    phases: ["reinstall"],
    routes: reinstallChoicesRoutes,
    prepare: async (world) => prepareReinstallChoicesWorld(world),
  },
  "compatibility-nuke-keeps-choices": {
    ...defaults,
    family: "compatibility",
    spec: "nuke-keeps-choices",
    phases: ["nuke"],
    routes: nukeChoicesRoutes,
    prepare: async (world) => prepareReinstallChoicesWorld(world),
  },
  "nuke-purge-failure": {
    ...defaults,
    family: "compatibility",
    spec: "nuke-purge-failure",
    phases: ["purge-failure"],
    routes: reinstallChoicesRoutes,
    prepare: async (world) => prepareReinstallChoicesWorld(world),
    verifyNetwork: assertNoInstallFailureDownloads,
  },
  "install-preparation-failure": {
    ...defaults,
    family: "compatibility",
    spec: "install-preparation-failure",
    phases: ["preparation-failure"],
    prepare: async (world) => prepareInstallPreparationFailureWorld(world),
    verifyNetwork: assertNoInstallFailureDownloads,
  },
  "fixed-status-shared-file": {
    ...defaults,
    family: "fixed-status",
    spec: "fixed-status-shared-file",
    phases: ["share"],
    // The case opens the fixed mod's page, which asks for its report counts.
    routes: async () => {
      const routes = await profileRoutes();
      return () => [
        ...routes(),
        {
          method: "GET",
          path: `/api/v2/reports/mod/${STATUS_FIXED_MOD}/counts`,
          status: 200,
          body: JSON.stringify({
            total: 0,
            open: 0,
            resolved: 0,
            dismissed: 0,
          }),
        },
      ];
    },
    prepare: async (world) =>
      prepareFixedStatusWorld(world, [STATUS_FIXED_MOD, STATUS_RIVAL_MOD]),
  },
  "skin-set-delete": {
    ...defaults,
    family: "profiles",
    spec: "skin-set-delete",
    phases: ["delete"],
    routes: profileRoutes,
    prepare: async (world: CreatedWorld) => {
      const modId = "local-skinset-sample";
      await prepareInstalledProfiles(
        world,
        [
          { profile: ALPHA, modIds: [modId] },
          { profile: BETA, modIds: [modId] },
        ],
        ALPHA.id,
      );
      const dir = path.join(world.configuration.roots.appData, "mods", modId);
      await mkdir(dir, { recursive: true });
      await writeFile(
        path.join(dir, "skinset.json"),
        JSON.stringify({
          id: "sample",
          name: "Sample set",
          model: "models/heroes_wip/bebop/bebop.vmdl_c",
          skins: [{ kind: "stock", label: "Default" }],
          trigger: { kind: "crouch", pitch: 40 },
        }),
      );
    },
  },
  "library-selection": {
    ...defaults,
    family: "profiles",
    spec: "library-selection",
    phases: ["select", "restart-selection"],
    routes: profileRoutes,
    prepare: async (world: CreatedWorld) => prepareProfileWorld(world),
  },
  "library-bulk-disable-failure": {
    ...defaults,
    family: "profiles",
    spec: "library-bulk-failure",
    phases: ["fail", "restart"],
    routes: profileRoutes,
    prepare: async (world: CreatedWorld) => prepareProfileWorld(world),
  },
  "library-bulk-delete-failure": {
    ...defaults,
    family: "profiles",
    spec: "library-bulk-failure",
    phases: ["fail", "restart"],
    routes: profileRoutes,
    prepare: async (world: CreatedWorld) => prepareProfileWorld(world),
  },
  "library-bulk-disable-away": {
    ...defaults,
    family: "profiles",
    spec: "library-bulk-failure",
    phases: ["away"],
    routes: profileRoutes,
    prepare: async (world: CreatedWorld) => prepareProfileWorld(world),
  },
  "downloads-pause": downloads,
  "downloads-range": downloads,
  "downloads-deleted-profile": downloads,
  "downloads-deleted-default": downloads,
  "downloads-cancel": { ...downloads, coverage: "ipc-recovery" },
  "downloads-cancel-connecting": downloads,
  "downloads-cancel-late-error": downloads,
  "downloads-cancel-queued": downloads,
  "downloads-reload-queued": downloads,
  "downloads-delete-queued": downloads,
  "downloads-restart": {
    ...downloads,
    exit: (phase: string) => (phase === "transfer" ? "interrupt" : "normal"),
  },
  "downloads-redirect": downloads,
  "downloads-wrong-range": downloads,
  "downloads-segmented": downloads,
  "downloads-segmented-off": downloads,
  "downloads-segmented-no-range": downloads,
  "downloads-segmented-range-error": downloads,
  "downloads-segmented-wrong-range": downloads,
  "downloads-segmented-corrupt": downloads,
  "downloads-segmented-pause": downloads,
  "downloads-segmented-cancel": { ...downloads, coverage: "ipc-recovery" },
  "downloads-segmented-restart": {
    ...downloads,
    exit: (phase: string) => (phase === "transfer" ? "interrupt" : "normal"),
  },
  "downloads-segmented-budget": downloads,
  "downloads-auth": downloads,
  "downloads-corrupt": downloads,
  "downloads-variants": downloads,
  "downloads-queue-error-toast": queueError,
  "downloads-queue-error-model-tab": { ...queueError, phases: ["model-tab"] },
  "downloads-queued-retry": {
    ...downloads,
    spec: "download-queue",
    phases: ["queue"],
  },
  "downloads-pause-queue": pauseQueue,
  "downloads-pause-queue-cancel": pauseQueue,
  "downloads-pause-queue-reload": pauseQueue,
  "downloads-pause-queue-restart": {
    ...pauseQueue,
    phases: ["pause", "restart-pause"],
    exit: (phase: string) => (phase === "pause" ? "interrupt" : "normal"),
  },
  "downloads-queued-waiting": {
    ...downloads,
    spec: "download-queue-waiting",
    phases: ["queue"],
  },
  "filesystem-backup-replace": filesystem,
  "filesystem-backup-merge": filesystem,
  "filesystem-lock": { ...filesystem, platforms: ["win32"] },
  "filesystem-collision": filesystem,
  "filesystem-shards": filesystem,
  "filesystem-crash-placed": crash,
  "shards-library": shards,
  "shards-conflicts": {
    ...shards,
    spec: "shards-conflicts",
    phases: ["cross-shard", "restart-cross-shard"],
  },
  "filesystem-crash-committed": crash,
  "filesystem-manifest-repair": manifestRepair,
  "missing-vpks-offline": missingVpks,
  "missing-vpks-live": {
    ...missingVpks,
    phases: ["detect-live", "restart-live"],
  },
  "gamebanana-single": catalog,
  "gamebanana-legacy-catalog": {
    ...defaults,
    family: "gamebanana",
    spec: "catalog-upgrade",
    phases: ["upgrade-catalog", "restart-upgrade"],
    routes: legacyCatalogRoutes,
    prepare: prepareLegacyCatalog,
    verifyNetwork: (_id: string, requests: readonly FixtureRequest[]) => {
      if (
        !requests.some(
          (request) =>
            request.url.includes("/apiv11/Mod/Index") &&
            request.responseStatus === 200,
        )
      )
        throw new Error("The upgraded catalog never synced from GameBanana");
    },
  },
  "gamebanana-multifile": catalog,
  "deep-link-other-file": {
    ...catalog,
    spec: "deep-link",
    phases: ["second-file"],
    routes: () => createCatalogRoutes("gamebanana-multifile"),
    verifyNetwork: (_id: string, requests: readonly FixtureRequest[]) =>
      assertCatalogNetwork("gamebanana-multifile", requests),
  },
  "deep-link-enabled": {
    ...catalog,
    spec: "deep-link-enabled",
    phases: ["enabled"],
    routes: () => createCatalogRoutes("gamebanana-single"),
    verifyNetwork: (_id: string, requests: readonly FixtureRequest[]) =>
      assertCatalogNetwork("gamebanana-single", requests),
  },
  "mod-files-error": {
    ...catalog,
    spec: "mod-files-error",
    phases: ["files-error"],
    // GameBanana's transport retries a 5xx three times, so the page's first
    // load and its first Retry each see four failures. The second Retry gets
    // the real file list, late enough for the spec to see the retry in flight.
    routes: async () => {
      const routes = await createCatalogRoutes("gamebanana-single");
      const outage = {
        status: 500,
        body: '{"_sErrorCode":"FIXTURE","_sErrorMessage":"Fixture outage"}',
      };
      return (origin: string) =>
        routes(origin).map((route) =>
          route.path === `/apiv11/Mod/${CATALOG_MOD_ID}/DownloadPage`
            ? Object.assign(route, {
                sequence: [
                  ...Array.from({ length: 8 }, () => outage),
                  {
                    status: route.status,
                    body: route.body,
                    headerDelayMs: 3_000,
                  },
                ],
              })
            : route,
        );
    },
    verifyNetwork: (_id: string, requests: readonly FixtureRequest[]) => {
      const statuses = requests
        .filter((request) =>
          request.url.startsWith(`/apiv11/Mod/${CATALOG_MOD_ID}/DownloadPage`),
        )
        .map((request) => request.responseStatus);
      if (statuses.join() !== `${"500,".repeat(8)}200`)
        throw new Error(
          `Expected a failed file list load, a failed retry and a successful retry, got ${statuses.join()}`,
        );
    },
  },
  "gamebanana-variants": catalog,
  "gamebanana-remembered": catalogLifecycle,
  "gamebanana-unremembered": catalogLifecycle,
  "gamebanana-switch": catalogLifecycle,
  "gamebanana-switch-failure": catalogLifecycle,
  "gamebanana-switch-reinstall": catalogLifecycle,
  "gamebanana-reselect": catalogLifecycle,
  "gamebanana-file-toggle": catalogLifecycle,
  "mod-options-missing-variant": {
    ...defaults,
    family: "gamebanana",
    spec: "mod-options-missing-variant",
    phases: ["missing-variants", "restart"],
    routes: modOptionsVariantRoutes,
    prepare: prepareModOptionsVariantWorld,
    verifyNetwork: assertModOptionsVariantNetwork,
  },
  "gamebanana-reinstall": catalogLifecycle,
  "gamebanana-reinstall-disabled": catalogLifecycle,
  "gamebanana-reinstall-readonly": {
    ...catalog,
    spec: "gamebanana-reinstall-readonly",
    phases: ["reinstall-readonly"],
  },
  "gamebanana-force-update": catalogLifecycle,
  "gamebanana-delete-parked": catalogDeleteParked,
  "gamebanana-delete-parked-disabled": catalogDeleteParked,
  "gamebanana-requirements": modRequirements,
  "gamebanana-multipak-update": {
    ...catalog,
    spec: "gamebanana-multipak-update",
    phases: ["update-toggle", "restart-uninstall"],
    routes: multipakUpdateRoutes,
    verifyNetwork: assertMultipakUpdateNetwork,
  },
  "gamebanana-update-routing": {
    ...catalog,
    spec: "gamebanana-update-routing",
    phases: ["update-auto", "restart-download-auto"],
    routes: updateRoutingRoutes,
    verifyNetwork: assertUpdateRoutingNetwork,
  },
  "gamebanana-variant-names": {
    ...catalog,
    spec: "gamebanana-variant-names",
    phases: ["variants", "restart"],
    routes: variantNamesRoutes,
    verifyNetwork: assertVariantNamesNetwork,
  },
  "gamebanana-archived-files": modUpdates,
  "gamebanana-update-choice": modUpdates,
  "gamebanana-renamed-single-file": modUpdates,
  "gamebanana-versioned-with-extras": modUpdates,
  "gamebanana-renamed-packs": {
    ...catalog,
    spec: "gamebanana-renamed-packs",
    phases: ["update"],
    routes: renamedPacksRoutes,
    verifyNetwork: assertRenamedPacksNetwork,
  },
  "gamebanana-update-broken-profile": {
    ...catalog,
    spec: "update-broken-profile",
    phases: ["update-restore"],
    routes: multipakUpdateRoutes,
    verifyNetwork: assertMultipakUpdateNetwork,
    prepare: async (world, origin) => {
      await catalog.prepare(world, origin);
      await prepareBrokenProfileWorld(world);
    },
  },
  "gamebanana-update-skip": {
    ...catalog,
    spec: "gamebanana-updates",
    phases: ["optional-file", "skip-update", "restart-skipped", "newer-update"],
  },
  "collection-retry-failed": {
    ...catalog,
    spec: "collection-download",
    phases: ["collection-retry"],
    routes: collectionRoutes,
    verifyNetwork: assertCollectionNetwork,
  },
  "grimoire-import": interchange,
  "hero-skins-active": heroSkins,
  "foundry-workspace-failure": {
    ...heroSkins,
    spec: "foundry-workspace-failure",
    phases: ["workspace-failure"],
    prepare: prepareFoundryWorld,
  },
  "foundry-revert-failure": {
    ...heroSkins,
    spec: "foundry-revert-failure",
    phases: ["revert-failure"],
    prepare: prepareFoundryWorld,
  },
  "stats-default-layout": stats,
  "stats-arrange-widgets": {
    ...stats,
    spec: "stats-arrange-widgets",
    phases: ["arrange", "restart-arrange"],
  },
  "stats-custom-tabs": {
    ...stats,
    spec: "stats-custom-tabs",
    phases: ["tabs", "restart-tabs"],
  },
  "stats-custom-queries": {
    ...stats,
    spec: "stats-custom-queries",
    phases: ["queries"],
  },
  "stats-season-filter": {
    ...stats,
    spec: "stats-season-filter",
    phases: ["season-filter"],
  },
  "stats-broken-endpoints": {
    ...stats,
    spec: "stats-broken-endpoints",
    phases: ["broken"],
  },
  "stats-items-error": {
    ...stats,
    spec: "stats-items-error",
    phases: ["player-error", "baseline-error", "catalog-error", "empty-items"],
    routes: statsItemsErrorRoutes,
    prepare: prepareStatsItemsErrorWorld,
    verifyNetwork: assertStatsItemsErrorNetwork,
  },
  "squads-friends": squads,
  "friend-mods": {
    ...squads,
    spec: "friend-mods",
    phases: ["friend-mods"],
    routes: friendModsRoutes,
  },
  "squads-reception": {
    ...squads,
    spec: "squads-reception",
    phases: ["reception"],
    routes: squadsReceptionRoutes,
    prepare: prepareSquadsReceptionWorld,
  },
  "perf-video-apply-restore": performance,
  "perf-video-changed-in-game": performance,
  "perf-video-adopt": performance,
  "perf-video-variant": performance,
  "perf-gameinfo-resync": { ...performance, spec: "performance-configs" },
  "perf-gameinfo-launch": { ...performance, spec: "performance-configs" },
  "perf-editor-undo": { ...performance, spec: "performance-configs" },
  "perf-import-paste": { ...performance, spec: "performance-configs" },
  "api-status-degraded": apiStatusDegraded,
  "network-diagnostics": networkDiagnostics,
  "network-diagnostics-internet-down": {
    ...networkDiagnostics,
    phases: ["internet-down"],
  },
} satisfies Record<string, Definition>;
export type ScenarioId = keyof typeof scenarios;
// Protect recovery and valid workflows that stricter error handling can break.
export const criticalScenarios: readonly ScenarioId[] = [
  "gamebanana-file-toggle",
  "gamebanana-reinstall-readonly",
  "compatibility-nuke-keeps-choices",
  "profiles-import-failures",
  "profiles-restore-during-sync",
  "downloads-queued-retry",
  "filesystem-crash-placed",
  "filesystem-crash-committed",
];
const isScenario = (value: string): value is ScenarioId =>
  Object.hasOwn(scenarios, value);
const supportsPlatform = (
  id: ScenarioId,
  platform: NodeJS.Platform = process.platform,
): boolean => {
  const platforms: readonly NodeJS.Platform[] = scenarios[id].platforms;
  return platforms.includes(platform);
};
export const parseScenarioId = (value = "about-smoke"): ScenarioId => {
  if (!isScenario(value)) throw new Error(`Unsupported E2E case '${value}'`);
  if (!supportsPlatform(value))
    throw new Error(
      `E2E case '${value}' supports ${scenarios[value].platforms.join(", ")}, not ${process.platform}`,
    );
  return value;
};
export const scenarioPhases = (id: ScenarioId) => scenarios[id].phases;
export const scenarioSpec = (id: ScenarioId) =>
  `./specs/${scenarios[id].spec}.e2e.ts`;

// WDIO's per-test timeout cannot be extended from inside a Mocha spec.
export const scenarioTimeoutMs = (id: ScenarioId) => {
  if (id === "monkey") return monkeyTimeoutMs(monkeyStepCount());
  // Measures an idle app for most of a minute.
  if (id === "window-pause") return 180_000;
  return scenarios[id].family === "local-large" ? 300_000 : 90_000;
};
export const selectScenarios = (
  suite: string,
  platform: NodeJS.Platform = process.platform,
): ScenarioId[] => {
  const ids = Object.keys(scenarios)
    .filter(isScenario)
    .filter((id) => supportsPlatform(id, platform))
    .filter(
      (id) =>
        suite === "all" ||
        (suite === "critical" && criticalScenarios.includes(id)) ||
        id === suite ||
        scenarios[id].family === suite ||
        scenarios[id].coverage === suite,
    );
  if (!ids.length) throw new Error(`Unknown or empty E2E suite '${suite}'`);
  return ids;
};
export const verifyPhase = async (
  id: ScenarioId,
  world: string,
  phase: string,
): Promise<void> => {
  const mode = scenarios[id].exit(phase);
  if (mode === "crash") await assertCrashEvidence(world);
  else if (mode === "normal") await assertNormalExit(world, phase);
  else await assertInterruptedExit(world, phase);
};
