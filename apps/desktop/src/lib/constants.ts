export const APP_NAME = "Deadlock Mod Manager";
export const GITHUB_REPO =
  "https://github.com/deadlock-mod-manager/deadlock-mod-manager";
export const REDDIT_URL = "https://www.reddit.com/r/DeadlockModManager/";
export const X_URL = "https://x.com/DLModManager";
export const DISCORD_URL = "https://deadlockmods.app/discord";
export const COMMISSIONS_URL = "https://commissions.deadlockmods.app/";
export const PRIVACY_POLICY_URL = "https://deadlockmods.app/privacy";
export const NETWORK_ACTIVITY_DOCS_URL =
  "https://docs.deadlockmods.app/using-mod-manager/privacy";
export const UPDATE_ROLLBACK_DOCS_URL =
  "https://docs.deadlockmods.app/using-mod-manager/update-channels#rolling-back-to-an-earlier-version";
export const APP_DESCRIPTION =
  'Deadlock Mod Manager is a tool for installing and managing mods for the Valve game "Deadlock".';
export const COPYRIGHT =
  "Not affiliated with Valve. Deadlock, and the Deadlock logo are registered trademarks of Valve Corporation.";

export const STORE_NAME = "state.json";
export const NOOP = () => {
  // Intentionally empty function
};

export enum SortType {
  DEFAULT = "default",
  LAST_UPDATED = "last updated",
  DOWNLOADS = "download count",
  RATING = "rating",
  RELEASE_DATE = "release date",
}

export enum ModCategory {
  MAPS = "Maps",
  SKINS = "Skins",
  GAMEPLAY_MODIFICATIONS = "Gameplay Modifications",
  HUD = "HUD",
  MODEL_REPLACEMENT = "Model Replacement",
  MUSIC = "Music",
  ABILITY_SOUNDS = "Abilities",
  WEAPON_SOUNDS = "Weapons",
  VOICE_LINES = "VOs",
  KILL_SOUNDS = "Killsounds",
  KILLSTREAK_MUSIC = "Killstreak Music",
  OTHER_MISC = "Other/Misc",
}

export const MOD_CATEGORY_ORDER = [
  ModCategory.SKINS,
  ModCategory.GAMEPLAY_MODIFICATIONS,
  ModCategory.HUD,
  ModCategory.MODEL_REPLACEMENT,
  ModCategory.MUSIC,
  ModCategory.MAPS,
  ModCategory.ABILITY_SOUNDS,
  ModCategory.WEAPON_SOUNDS,
  ModCategory.VOICE_LINES,
  ModCategory.KILL_SOUNDS,
  ModCategory.KILLSTREAK_MUSIC,
  ModCategory.OTHER_MISC,
] as const;

/**
 * Translation keys under `modCategories`, for the places that render a category
 * to the user rather than matching on it. Categories the API invents outside
 * this list have no key and fall back to their raw name.
 */
const MOD_CATEGORY_LABEL_KEYS: Partial<Record<ModCategory, string>> = {
  [ModCategory.MAPS]: "maps",
  [ModCategory.SKINS]: "skins",
  [ModCategory.GAMEPLAY_MODIFICATIONS]: "gameplay",
  [ModCategory.HUD]: "hud",
  [ModCategory.MODEL_REPLACEMENT]: "models",
  [ModCategory.MUSIC]: "music",
  [ModCategory.ABILITY_SOUNDS]: "abilitySounds",
  [ModCategory.WEAPON_SOUNDS]: "weaponSounds",
  [ModCategory.VOICE_LINES]: "voiceLines",
  [ModCategory.KILL_SOUNDS]: "killSounds",
  [ModCategory.KILLSTREAK_MUSIC]: "killstreakMusic",
  [ModCategory.OTHER_MISC]: "other",
};

export function getModCategoryLabelKey(category: string): string | null {
  return MOD_CATEGORY_LABEL_KEYS[category as ModCategory] ?? null;
}

export function getModCategoryDisplayName(category: string): string {
  switch (category) {
    case ModCategory.MAPS:
      return "Maps";
    case ModCategory.GAMEPLAY_MODIFICATIONS:
      return "Gameplay";
    case ModCategory.MODEL_REPLACEMENT:
      return "Models";
    case ModCategory.OTHER_MISC:
      return "Other";
    case ModCategory.ABILITY_SOUNDS:
      return "Ability Sounds";
    case ModCategory.WEAPON_SOUNDS:
      return "Weapon Sounds";
    case ModCategory.VOICE_LINES:
      return "Voice Lines";
    case ModCategory.KILL_SOUNDS:
      return "Kill Sounds";
    default:
      return category;
  }
}

export const UPDATED_RECENTLY_DAYS = 3;
export const UPDATED_RECENTLY_MS = UPDATED_RECENTLY_DAYS * 24 * 60 * 60 * 1000;
export const UPDATED_RECENTLY_THRESHOLD = new Date("2026-02-07T17:00:00Z");
export const STALE_MOD_REPORT_THRESHOLD = 5;
export const STALE_MOD_DAYS = 30;

/** Top-downloaded mods per category each weekly featured pick is drawn from. */
export const FEATURED_POOL_SIZE = 20;
/** Trending = released within this window, ranked by downloads per day. */
export const TRENDING_WINDOW_DAYS = 30;
export const TRENDING_LIMIT = 8;

// Paint the Town update: https://store.steampowered.com/news/app/1422450/view/669505296465396531
// The patch went live with this post, so mod updates from earlier that day
// still target the old game.
export const MOD_OUTDATED_CUTOFF_SECONDS = Math.floor(
  new Date("2026-10-16T21:00:07Z").getTime() / 1_000,
);

// Client-side toggles for features that are still settling. Stored locally so
// anyone can opt in from Settings without signing in.
export const EXPERIMENTAL_FEATURES = [
  "custom-maps",
  "mod-foundry",
  "performance-configs",
  "cloud-backup",
  "plugins",
  "squads",
] as const;

// Features outside mod management that users can turn off from Settings to
// keep the app lean. A feature that also has an experimental flag needs both
// switches on; see lib/features.ts.
export const OPTIONAL_FEATURES = [
  "stats",
  "server-browser",
  "server-picker",
  "crosshairs",
  "skins",
  "autoexec",
  "performance",
  "foundry",
  "plugins",
] as const;

/**
 * Marks the live bridge HUD mod in the library, the way `local://manual` marks
 * hand-added mods. The Live tab needs it, and it needs `-condebug`.
 */
export const LIVE_BRIDGE_LINK = "local://dmm-live-bridge";

export const isLiveBridge = (mod: { remoteUrl: string }): boolean =>
  mod.remoteUrl === LIVE_BRIDGE_LINK;

/** Marks the Squads icon HUD, which next-match skins add and remove. */
export const SQUADS_HUD_LINK = "local://dmm-squads-hud";

export const isSquadsHud = (mod: { remoteUrl: string }): boolean =>
  mod.remoteUrl === SQUADS_HUD_LINK;

export const APP_UPDATE_TOAST_ID = "app-update";

export const HERO_SKINS_SEARCH_ID = "hero-skins-search";
