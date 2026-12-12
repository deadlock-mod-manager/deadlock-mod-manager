import type { KeybindAction, KeyCombo } from "@/lib/keybinds";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** No hints until the user has had the app for this long. */
const HINTS_QUIET_PERIOD_MS = 3 * HOUR_MS;
/** A hint closed without "Got it" this many times stops showing. */
export const HINT_MAX_IGNORES = 2;
/** How long the page has to sit without input before a hint appears. */
export const HINT_IDLE_MS = 2000;

// Ordered by priority: when several hints could show on the same page, the
// first one in this list wins.
const FEATURE_HINTS = [
  { id: "import-from-manager", i18nKey: "importFromManager", minAgeDays: 0 },
  { id: "my-mods-menu", i18nKey: "myModsMenu", minAgeDays: 1 },
  { id: "mod-context-menu", i18nKey: "modContextMenu", minAgeDays: 1 },
  { id: "load-order", i18nKey: "loadOrder", minAgeDays: 0 },
  { id: "mod-repairs", i18nKey: "modRepairs", minAgeDays: 1 },
  { id: "find-broken-mod", i18nKey: "findBrokenMod", minAgeDays: 1 },
  {
    id: "mods-folder-shortcut",
    i18nKey: "modsFolderShortcut",
    minAgeDays: 0,
    keybind: "openModsFolder",
  },
  { id: "profiles", i18nKey: "profiles", minAgeDays: 1 },
  {
    id: "remote-install",
    i18nKey: "remoteInstall",
    minAgeDays: 0,
    emote: "/brand/gamebanana.png",
  },
  {
    id: "settings-search",
    i18nKey: "settingsSearch",
    minAgeDays: 0,
    shortcut: "Mod+F",
  },
  { id: "minimal-mode", i18nKey: "minimalMode", minAgeDays: 1 },
  { id: "custom-mod-sources", i18nKey: "customModSources", minAgeDays: 0 },
  { id: "randomized-groups", i18nKey: "randomizedGroups", minAgeDays: 1 },
  { id: "party-planner", i18nKey: "partyPlanner", minAgeDays: 0 },
  {
    id: "wardrobe",
    i18nKey: "wardrobe",
    minAgeDays: 0,
  },
  { id: "analyze-local-mods", i18nKey: "analyzeLocalMods", minAgeDays: 1 },
  // Anchored in the sidebar, so they could show on any page; kept low so
  // page-specific hints win.
  { id: "performance-configs", i18nKey: "performanceConfigs", minAgeDays: 0 },
  { id: "server-picker", i18nKey: "serverPicker", minAgeDays: 0 },
  { id: "foundry", i18nKey: "foundry", minAgeDays: 0 },
  { id: "server-browser", i18nKey: "serverBrowser", minAgeDays: 0 },
  { id: "skin-randomizer", i18nKey: "skinRandomizer", minAgeDays: 1 },
  { id: "stats-customize", i18nKey: "statsCustomize", minAgeDays: 0 },
  {
    id: "nightly-channel",
    i18nKey: "nightlyChannel",
    minAgeDays: 2,
    emote: "/emotes/wicked.webp",
  },
] as const satisfies readonly {
  id: string;
  i18nKey: string;
  minAgeDays: number;
  /** A fixed combo such as `Mod+F`. */
  shortcut?: KeyCombo;
  /** A user-configurable keybind whose current combo the hint shows. */
  keybind?: KeybindAction;
  /** Decorative image shown next to the title. */
  emote?: string;
}[];

export type FeatureHint = (typeof FEATURE_HINTS)[number];
export type FeatureHintId = FeatureHint["id"];

/** Visits or clicks that make a count-based hint relevant. */
export type FeatureHintCounter =
  | "settingsVisits"
  | "statsVisits"
  | "modsFolderOpens";

export type FeatureHintsProgress = {
  enabled: boolean;
  /** When the user first finished onboarding with hints available. */
  startedAt: number | null;
  /** First time each hint's control was on screen. */
  firstSeenAt: Partial<Record<FeatureHintId, number>>;
  used: Partial<Record<FeatureHintId, true>>;
  retired: Partial<Record<FeatureHintId, true>>;
  ignoredCount: Partial<Record<FeatureHintId, number>>;
  counters: Partial<Record<FeatureHintCounter, number>>;
};

export const DEFAULT_FEATURE_HINTS_PROGRESS: FeatureHintsProgress = {
  enabled: true,
  startedAt: null,
  firstSeenAt: {},
  used: {},
  retired: {},
  ignoredCount: {},
  counters: {},
};

export const getFeatureHint = (id: FeatureHintId): FeatureHint => {
  const hint = FEATURE_HINTS.find((entry) => entry.id === id);
  if (!hint) {
    throw new Error(`Unknown feature hint: ${id}`);
  }
  return hint;
};

export const hintPriority = (id: FeatureHintId): number =>
  FEATURE_HINTS.findIndex((entry) => entry.id === id);

/**
 * Whether the persisted progress and timing rules allow `id` to show. Page
 * conditions such as "has 8 mods" are checked by the caller.
 */
export const canShowHint = (
  id: FeatureHintId,
  progress: FeatureHintsProgress,
  now: number,
): boolean => {
  if (!progress.enabled || progress.used[id] || progress.retired[id]) {
    return false;
  }
  if (
    progress.startedAt === null ||
    now - progress.startedAt < HINTS_QUIET_PERIOD_MS
  ) {
    return false;
  }
  const firstSeenAt = progress.firstSeenAt[id];
  return (
    firstSeenAt !== undefined &&
    now - firstSeenAt >= getFeatureHint(id).minAgeDays * DAY_MS
  );
};
