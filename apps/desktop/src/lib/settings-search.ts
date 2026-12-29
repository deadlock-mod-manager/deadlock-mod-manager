import type { Platform } from "@tauri-apps/plugin-os";
import { EXPERIMENTAL_FEATURES, OPTIONAL_FEATURES } from "@/lib/constants";
import type { ExperimentalFeature } from "@/lib/store/slices/ui";

export const SETTINGS_TAB_LABEL_KEYS = {
  "launch-options": "settings.launchOptions",
  autoexec: "settings.autoexec",
  game: "settings.game",
  mods: "settings.mods",
  application: "settings.application",
  features: "settings.features",
  themes: "settings.themes",
  background: "settings.background",
  network: "settings.network",
  integrations: "settings.integrations",
  plugin: "settings.plugin",
  discord: "settings.discord",
  tools: "settings.tools",
  backups: "settings.backups",
  logging: "settings.logging",
  experimental: "settings.experimental",
  "match-data": "matchSync.title",
  privacy: "settings.privacy",
  about: "settings.information",
} as const;

type SettingsTab = keyof typeof SETTINGS_TAB_LABEL_KEYS;

/** Former settings tabs that now have their own page; their results open it. */
const SETTINGS_TAB_ROUTES = new Map<SettingsTab, string>([
  ["plugin", "/plugins/manage"],
  ["experimental", "/experimental"],
]);

type SearchableText = {
  titleKey: string;
  descriptionKey?: string;
  /** Platforms that render this setting. Omitted when every platform does. */
  platforms?: Platform[];
  requiresSkinsPage?: boolean;
};

export type SettingsSearchSection = SearchableText & {
  /** Anchor rendered by `<Section searchId>`; omitted when the tab is the target. */
  id?: string;
  tab: SettingsTab;
  settings?: SearchableText[];
  /** Hidden while this experimental feature is off. */
  experimental?: ExperimentalFeature;
};

export type SettingsSearchResult = {
  tab: SettingsTab;
  /** Set when the result lives on another page instead of a settings tab. */
  route?: string;
  sectionId?: string;
  titleKey: string;
  title: string;
  breadcrumb: string;
};

export const SETTINGS_SEARCH_INDEX: SettingsSearchSection[] = [
  {
    id: "mod-sources",
    tab: "mods",
    titleKey: "modSources.title",
    descriptionKey: "modSources.description",
    settings: [
      {
        titleKey: "modSources.add",
        descriptionKey: "modSources.addDescription",
      },
      {
        titleKey: "modSources.remove",
        descriptionKey: "modSources.removeDescription",
      },
    ],
  },
  {
    tab: "launch-options",
    titleKey: "settings.launchOptions",
    descriptionKey: "settings.launchOptionsDescription",
    settings: [
      {
        titleKey: "settings.autoCondebug",
        descriptionKey: "settings.autoCondebugDescription",
      },
    ],
  },
  {
    tab: "autoexec",
    titleKey: "settings.autoexec",
    descriptionKey: "settings.autoexecDescription",
  },
  {
    id: "game-path",
    tab: "game",
    titleKey: "settings.gamePath",
    descriptionKey: "settings.gamePathDescription",
  },
  {
    id: "steam-path",
    tab: "game",
    titleKey: "settings.steamPath",
    descriptionKey: "settings.steamPathSectionDescription",
  },
  {
    id: "game-config",
    tab: "game",
    titleKey: "settings.gameConfigManagement",
    descriptionKey: "settings.gameConfigDescription",
    settings: [
      { titleKey: "game.createBackup" },
      { titleKey: "game.restoreBackup" },
      { titleKey: "game.resetToVanilla" },
      {
        titleKey: "settings.removeDmmPathsOnExit",
        descriptionKey: "settings.removeDmmPathsOnExitDescription",
      },
      { titleKey: "game.validateConfiguration" },
    ],
  },
  {
    id: "game-guard",
    tab: "game",
    titleKey: "settings.gameGuardSectionTitle",
    descriptionKey: "settings.gameGuardSectionDescription",
    settings: [
      {
        titleKey: "settings.gameGuard",
        descriptionKey: "settings.gameGuardDescription",
      },
      {
        titleKey: "launchHealth.settings.title",
        descriptionKey: "launchHealth.settings.description",
      },
    ],
  },
  {
    id: "hero-parser",
    tab: "game",
    titleKey: "heroParser.settingsTitle",
    descriptionKey: "heroParser.settingsDescription",
  },
  {
    id: "mod-installing",
    tab: "mods",
    titleKey: "settings.modInstallingSectionTitle",
    descriptionKey: "settings.modInstallingSectionDescription",
    settings: [
      {
        titleKey: "settings.autoReapplyMods",
        descriptionKey: "settings.autoReapplyModsDescription",
      },
      {
        titleKey: "settings.heroConflictWarning",
        descriptionKey: "settings.heroConflictWarningDescription",
      },
      {
        titleKey: "settings.mapModsLaunchWarning",
        descriptionKey: "settings.mapModsLaunchWarningDescription",
      },
    ],
  },
  {
    id: "mod-repair",
    tab: "mods",
    titleKey: "settings.modRepairSectionTitle",
    descriptionKey: "settings.modRepairSectionDescription",
    settings: [
      {
        titleKey: "settings.autoFixMods",
        descriptionKey: "settings.autoFixModsDescription",
      },
    ],
  },
  {
    id: "hero-skins",
    tab: "mods",
    titleKey: "settings.heroSkins",
    descriptionKey: "settings.heroSkinsDescription",
    settings: [
      {
        titleKey: "squads.settings.hotSwap.title",
        descriptionKey: "squads.settings.hotSwap.descriptionOff",
        platforms: ["windows"],
      },
      {
        titleKey: "squads.settings.hotSwap.guard.title",
        descriptionKey: "squads.settings.hotSwap.guard.description",
        platforms: ["windows"],
      },
      {
        titleKey: "squads.settings.hotSwap.nativeCards.title",
        descriptionKey: "squads.settings.hotSwap.nativeCards.description",
        platforms: ["windows"],
      },
      {
        titleKey: "squads.settings.hotSwap.iconHud.title",
        descriptionKey: "squads.settings.hotSwap.iconHud.description",
        platforms: ["windows"],
      },
      {
        titleKey: "settings.heroExtras",
        descriptionKey: "settings.heroExtrasDescription",
        requiresSkinsPage: true,
      },
    ],
  },
  {
    id: "mod-browsing",
    tab: "mods",
    titleKey: "settings.modBrowsingSectionTitle",
    descriptionKey: "settings.modBrowsingSectionDescription",
    settings: [
      {
        titleKey: "settings.defaultSort",
        descriptionKey: "settings.defaultSortDescription",
      },
      {
        titleKey: "settings.modsStorePagination",
        descriptionKey: "settings.modsStorePaginationDescription",
      },
      {
        titleKey: "settings.showModUpdateBadges",
        descriptionKey: "settings.showModUpdateBadgesDescription",
      },
    ],
  },
  {
    id: "download-cache-location",
    tab: "mods",
    titleKey: "settings.downloadCacheLocation",
    descriptionKey: "settings.downloadCacheLocationDescription",
  },
  {
    id: "system",
    tab: "application",
    titleKey: "settings.systemSettings",
    descriptionKey: "settings.systemSettingsDescription",
    settings: [
      {
        titleKey: "settings.launchVanillaNoArgs",
        descriptionKey: "settings.launchVanillaNoArgsDescription",
      },
      {
        titleKey: "settings.silentLaunch",
        descriptionKey: "settings.silentLaunchDescription",
        platforms: ["windows", "linux"],
      },
      {
        titleKey: "settings.minimizeToTray",
        descriptionKey: "settings.minimizeToTrayDescription",
        platforms: ["windows", "macos"],
      },
      {
        titleKey: "settings.closeToTray",
        descriptionKey: "settings.closeToTrayDescription",
        platforms: ["windows", "macos"],
      },
      { titleKey: "settings.toastPosition" },
      {
        titleKey: "settings.desktopNotifications",
        descriptionKey: "settings.desktopNotificationsDescription",
      },
      {
        titleKey: "settings.autoUpdate",
        descriptionKey: "settings.autoUpdateDescription",
      },
      {
        titleKey: "settings.updateChannel",
        descriptionKey: "settings.updateChannelDescription",
      },
      {
        titleKey: "builders.settingsTitle",
        descriptionKey: "builders.settingsDescription",
      },
      {
        titleKey: "keybinds.title",
        descriptionKey: "keybinds.rowDescription",
      },
    ],
  },
  {
    id: "appearance",
    tab: "application",
    titleKey: "settings.appearance",
    descriptionKey: "settings.appearanceDescription",
    settings: [
      {
        titleKey: "settings.theme",
        descriptionKey: "settings.themeDescription",
      },
      {
        titleKey: "settings.audioVolume",
        descriptionKey: "settings.audioVolumeDescription",
      },
      {
        titleKey: "settings.featureTips",
        descriptionKey: "settings.featureTipsDescription",
      },
      {
        titleKey: "settings.modelPreview",
        descriptionKey: "settings.modelPreviewDescription",
      },
    ],
  },
  {
    id: "language",
    tab: "application",
    titleKey: "settings.languageSettings",
    descriptionKey: "settings.languageSettingsDescription",
    settings: [
      {
        titleKey: "settings.language",
        descriptionKey: "settings.languageDescription",
      },
    ],
  },
  {
    tab: "themes",
    titleKey: "settings.themes",
  },
  {
    id: "background",
    tab: "background",
    titleKey: "settings.background",
    descriptionKey: "settings.backgroundDescription",
    settings: [
      {
        titleKey: "settings.backgroundImage",
        descriptionKey: "settings.backgroundImageDescription",
      },
      { titleKey: "settings.backgroundOpacity" },
      { titleKey: "settings.backgroundBlur" },
      {
        titleKey: "settings.backgroundIncludeSidebar",
        descriptionKey: "settings.backgroundIncludeSidebarDescription",
      },
      { titleKey: "settings.backgroundIncludeTopBar" },
      { titleKey: "settings.backgroundIncludeBottomBar" },
    ],
  },
  {
    id: "fileserver",
    tab: "network",
    titleKey: "settings.fileserverSectionTitle",
    descriptionKey: "settings.networkDescription",
    settings: [
      {
        titleKey: "settings.segmentedDownloads",
        descriptionKey: "settings.segmentedDownloadsDescription",
      },
    ],
  },
  {
    id: "gamebanana",
    tab: "integrations",
    titleKey: "settings.gamebanana",
    descriptionKey: "settings.gamebananaDescription",
    settings: [
      {
        titleKey: "settings.remoteInstall",
        descriptionKey: "settings.remoteInstallDescription",
      },
    ],
  },
  {
    id: "proxy",
    tab: "network",
    titleKey: "settings.proxy",
    descriptionKey: "settings.proxyDescription",
    settings: [
      {
        titleKey: "settings.proxyEnable",
        descriptionKey: "settings.proxyEnableDescription",
      },
      {
        titleKey: "settings.proxyAuth",
        descriptionKey: "settings.proxyAuthDescription",
      },
      {
        titleKey: "settings.proxyBypass",
        descriptionKey: "settings.proxyBypassDescription",
      },
    ],
  },
  {
    tab: "plugin",
    titleKey: "settings.plugin",
    descriptionKey: "settings.pluginDescription",
    settings: [
      { titleKey: "plugins.manage.installFromFile" },
      {
        titleKey: "plugins.manage.findMore.title",
        descriptionKey: "plugins.manage.findMore.body",
      },
    ],
  },
  {
    tab: "discord",
    titleKey: "settings.discord",
    descriptionKey: "gamePresence.settingsDescription",
    settings: [
      {
        titleKey: "gamePresence.title",
        descriptionKey: "gamePresence.description",
      },
      {
        titleKey: "gamePresence.hidePartySize",
        descriptionKey: "gamePresence.hidePartySizeDescription",
      },
      {
        titleKey: "gamePresence.templatesTitle",
        descriptionKey: "gamePresence.templatesDescription",
      },
      {
        titleKey: "gamePresence.heroOverrides.title",
        descriptionKey: "gamePresence.heroOverrides.description",
      },
    ],
  },
  {
    tab: "tools",
    titleKey: "settings.tools",
    descriptionKey: "settings.toolsDescription",
    settings: [
      { titleKey: "repairModFolder.action" },
      { titleKey: "settings.openGameFolder" },
      { titleKey: "settings.openModsFolder" },
      { titleKey: "settings.openModsDataFolder" },
      {
        titleKey: "settings.troubleshooting",
        descriptionKey: "settings.troubleshootingDescription",
      },
      {
        titleKey: "settings.restoreVpkScanAlert",
        descriptionKey: "settings.restoreVpkScanAlertDescription",
      },
      {
        titleKey: "settings.clearCatalog",
        descriptionKey: "settings.clearCatalogDescription",
      },
      {
        titleKey: "debug.wipeCatalog",
        descriptionKey: "debug.wipeCatalogDescription",
      },
      {
        titleKey: "settings.clearDownloadCache",
        descriptionKey: "settings.clearDownloadCacheDescription",
      },
      {
        titleKey: "settings.clearAllModsData",
        descriptionKey: "settings.clearAllModsDataDescription",
      },
      {
        titleKey: "debug.clearModsState",
        descriptionKey: "debug.clearModsStateDescription",
      },
      {
        titleKey: "settings.clearAllMods",
        descriptionKey: "settings.clearAllModsDescription",
      },
      {
        titleKey: "settings.dangerZone",
        descriptionKey: "settings.dangerZoneDescription",
      },
    ],
  },
  {
    tab: "backups",
    titleKey: "settings.addonsBackup",
    descriptionKey: "settings.addonsBackupDescription",
    settings: [
      {
        titleKey: "settings.backupMode",
        descriptionKey: "settings.backupModeDescription",
      },
      {
        titleKey: "settings.maxBackupCount",
        descriptionKey: "settings.maxBackupCountDescription",
      },
    ],
  },
  {
    tab: "logging",
    titleKey: "settings.logging",
    descriptionKey: "settings.loggingDescription",
    settings: [
      {
        titleKey: "settings.modManagerLogs",
        descriptionKey: "settings.modManagerLogsDescription",
      },
      {
        titleKey: "settings.crashDumps",
        descriptionKey: "settings.crashDumpsDescription",
      },
      {
        titleKey: "settings.askAi",
        descriptionKey: "settings.askAiDescription",
      },
    ],
  },
  {
    tab: "features",
    titleKey: "optionalFeatures.title",
    descriptionKey: "optionalFeatures.description",
    settings: [
      {
        titleKey: "optionalFeatures.minimal.title",
        descriptionKey: "optionalFeatures.minimal.description",
      },
      ...OPTIONAL_FEATURES.map((feature) => ({
        titleKey: `optionalFeatures.features.${feature}.title`,
        descriptionKey: `optionalFeatures.features.${feature}.description`,
      })),
    ],
  },
  {
    tab: "experimental",
    titleKey: "featureFlags.title",
    descriptionKey: "featureFlags.description",
    settings: EXPERIMENTAL_FEATURES.map((feature) => ({
      titleKey: `featureFlags.features.${feature}.title`,
      descriptionKey: `featureFlags.features.${feature}.description`,
    })),
  },
  {
    id: "privacy",
    tab: "privacy",
    titleKey: "privacy.title",
    descriptionKey: "privacy.description",
    settings: [
      {
        titleKey: "privacy.hideNSFWContent",
        descriptionKey: "privacy.hideNSFWDescription",
      },
      {
        titleKey: "privacy.disableNSFWBlur",
        descriptionKey: "privacy.disableNSFWBlurDescription",
      },
      {
        titleKey: "privacy.blurStrength",
        descriptionKey: "privacy.blurStrengthDescription",
      },
      {
        titleKey: "privacy.lightweightNSFWBlur",
        descriptionKey: "privacy.lightweightNSFWBlurDescription",
        platforms: ["linux"],
      },
      {
        titleKey: "privacy.showLikelyNSFW",
        descriptionKey: "privacy.showLikelyNSFWDescription",
      },
      {
        titleKey: "privacy.rememberPerItemChoices",
        descriptionKey: "privacy.rememberPerItemChoicesDescription",
      },
      { titleKey: "privacy.savedPerItemChoices" },
      { titleKey: "privacy.clearPerItemChoices" },
      {
        titleKey: "privacy.playerStats",
        descriptionKey: "privacy.playerStatsDescription",
      },
      {
        titleKey: "privacy.analyticsEnabled",
        descriptionKey: "privacy.analyticsEnabledDescription",
      },
      {
        titleKey: "privacy.networkActivity",
        descriptionKey: "privacy.networkActivityDescription",
      },
    ],
  },
  {
    id: "skin-sync",
    tab: "integrations",
    titleKey: "settings.skinSync",
    descriptionKey: "settings.skinSyncDescription",
    experimental: "squads",
  },
  {
    tab: "match-data",
    titleKey: "matchSync.title",
    descriptionKey: "matchSync.overview.description",
  },
  {
    id: "ingest-tool",
    tab: "match-data",
    titleKey: "settings.ingestTool.sectionTitle",
    descriptionKey: "settings.ingestTool.sectionDescription",
    settings: [
      {
        titleKey: "settings.ingestTool.title",
        descriptionKey: "settings.ingestTool.description",
      },
    ],
  },
  {
    id: "match-sync",
    tab: "match-data",
    titleKey: "matchSync.account.title",
    descriptionKey: "matchSync.account.description",
    settings: [
      {
        titleKey: "matchSync.enable.title",
        descriptionKey: "matchSync.enable.description",
      },
      {
        titleKey: "matchSync.fullSync.title",
        descriptionKey: "matchSync.fullSync.description",
      },
    ],
  },
  {
    tab: "about",
    titleKey: "about.title",
    descriptionKey: "about.description",
    settings: [
      {
        titleKey: "about.resetOnboarding",
        descriptionKey: "about.resetOnboardingDescription",
      },
      {
        titleKey: "about.resetFeatureTips",
        descriptionKey: "about.resetFeatureTipsDescription",
      },
      { titleKey: "about.thirdPartyNotices" },
    ],
  },
];

const MAX_RESULTS = 20;
const WHITESPACE_REGEX = /\s+/;
const DIACRITICS_REGEX = /\p{Diacritic}/gu;

const normalize = (text: string) =>
  text.normalize("NFD").replace(DIACRITICS_REGEX, "").toLowerCase();

export type SettingsSearchEntry = {
  result: SettingsSearchResult;
  haystack: string;
  normalizedTitle: string;
};

const rendersOn = (item: SearchableText, platform?: Platform) =>
  !platform || !item.platforms || item.platforms.includes(platform);

export const buildSettingsSearchIndex = (
  sections: SettingsSearchSection[],
  translate: (key: string) => string,
  platform?: Platform,
  skinsEnabled = true,
): SettingsSearchEntry[] =>
  sections.flatMap((section) => {
    if (!rendersOn(section, platform)) return [];
    const tabLabel = translate(SETTINGS_TAB_LABEL_KEYS[section.tab]);
    const sectionTitle = translate(section.titleKey);
    const sectionBreadcrumb =
      sectionTitle === tabLabel ? tabLabel : `${tabLabel} › ${sectionTitle}`;

    const toEntry = (
      item: SearchableText,
      breadcrumb: string,
      context: string,
    ): SettingsSearchEntry => {
      const title = translate(item.titleKey);
      const description = item.descriptionKey
        ? translate(item.descriptionKey)
        : undefined;
      return {
        result: {
          tab: section.tab,
          route: SETTINGS_TAB_ROUTES.get(section.tab),
          sectionId: section.id,
          titleKey: item.titleKey,
          title,
          breadcrumb,
        },
        haystack: normalize(`${context} ${title} ${description ?? ""}`),
        normalizedTitle: normalize(title),
      };
    };

    return [toEntry(section, tabLabel, tabLabel)].concat(
      (section.settings ?? [])
        .filter(
          (setting) =>
            rendersOn(setting, platform) &&
            (!setting.requiresSkinsPage || skinsEnabled),
        )
        .map((setting) =>
          toEntry(setting, sectionBreadcrumb, `${tabLabel} ${sectionTitle}`),
        ),
    );
  });

const rankNormalized = (normalizedTitle: string, query: string) => {
  if (normalizedTitle.startsWith(query)) return 0;
  if (normalizedTitle.includes(query)) return 1;
  return 2;
};

export const querySettingsSearchIndex = (
  index: readonly SettingsSearchEntry[],
  query: string,
): SettingsSearchResult[] => {
  const normalizedQuery = normalize(query.trim());
  if (!normalizedQuery) return [];
  const terms = normalizedQuery.split(WHITESPACE_REGEX);

  const buckets: [
    SettingsSearchResult[],
    SettingsSearchResult[],
    SettingsSearchResult[],
  ] = [[], [], []];

  for (const entry of index) {
    let matched = true;
    for (const term of terms) {
      if (!entry.haystack.includes(term)) {
        matched = false;
        break;
      }
    }
    if (!matched) continue;
    buckets[rankNormalized(entry.normalizedTitle, normalizedQuery)].push(
      entry.result,
    );
  }

  const results: SettingsSearchResult[] = [];
  for (const bucket of buckets) {
    for (const item of bucket) {
      results.push(item);
      if (results.length >= MAX_RESULTS) return results;
    }
  }
  return results;
};

/**
 * Matches every query word against a setting's title, description, and the
 * tab/section it lives in. Title matches rank above description-only matches.
 * With `platform`, settings the settings page hides there are skipped.
 */
export const searchSettings = (
  query: string,
  translate: (key: string) => string,
  sections: SettingsSearchSection[] = SETTINGS_SEARCH_INDEX,
  platform?: Platform,
  skinsEnabled = true,
): SettingsSearchResult[] => {
  if (!query.trim()) return [];
  return querySettingsSearchIndex(
    buildSettingsSearchIndex(sections, translate, platform, skinsEnabled),
    query,
  );
};
